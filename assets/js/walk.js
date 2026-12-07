// Procedural in-place walk for the oni-samurai rig (Hips → legs/toes, spine → arms, six coat bones).
// Feet follow a planted stance path with heel strike and toe-off, the legs are solved with two-bone IK,
// the pelvis height is solved from the loaded leg(s) and the coat flaps follow the swinging thighs.
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const gauss = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
const { lerp, clamp } = MathUtils;

export const WALK_DEFAULTS = {
  period: 1.25, // seconds per full stride (slow, heavy walk)
  stanceFraction: 0.62, // share of the cycle a foot is planted
  stride: 0.3,
  track: 0.105, // half the distance between the feet
  toeOut: 6 * DEG,
  heelStrikePitch: 17 * DEG,
  toeOffPitch: 36 * DEG,
  heelFlick: 0.056,
  toeClearance: 0.028,
  stanceKnee: 4 * DEG,
  loadingKnee: 6 * DEG,
  preSwingKnee: 34 * DEG,
  hipSway: 0.022,
  hipYaw: 5 * DEG,
  hipDrop: 3.5 * DEG,
  lean: 3 * DEG,
  armSwing: 11 * DEG,
  headTilt: 3 * DEG,
  coatFollow: 1,
};

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const _euler = new Euler();
const _v = new Vector3();
const _q = new Quaternion();

export class WalkCycle {
  constructor(root, options = {}) {
    this.o = { ...WALK_DEFAULTS, ...options };
    this.bones = {};
    root.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    const b = this.bones;
    this.armature = b.Hips.parent;
    this.time = 0;
    this.speed = 1;
    this.restHips = b.Hips.position.clone();

    // rest position of a bone in armature space (the rig is authored with identity rest rotations)
    const rest = (name) => {
      const p = new Vector3();
      for (let n = b[name]; n && n !== this.armature; n = n.parent) p.add(n.position);
      return p;
    };

    this.legs = ['Left', 'Right'].map((side) => {
      const hip = rest(`${side}UpperLeg`);
      const knee = rest(`${side}LowerLeg`);
      const ankle = rest(`${side}Foot`);
      const toes = rest(`${side}Toes`);
      const thigh = knee.clone().sub(hip).normalize();
      return {
        side,
        sign: side === 'Left' ? 1 : -1,
        upper: b[`${side}UpperLeg`],
        lower: b[`${side}LowerLeg`],
        foot: b[`${side}Foot`],
        toes: b[`${side}Toes`],
        hipOffset: hip.clone().sub(rest('Hips')),
        a: knee.distanceTo(hip),
        c: ankle.distanceTo(knee),
        thighRest: thigh,
        shinRest: ankle.clone().sub(knee).normalize(),
        restAngle: Math.atan2(thigh.z, -thigh.y),
        ankleY: ankle.y,
        heelToAnkle: new Vector3(0, ankle.y, 0.076),
        ballToAnkle: new Vector3(0, ankle.y, -(toes.z - ankle.z)),
        ballForward: toes.z - ankle.z,
        swing: 0,
        pose: { ankle: new Vector3(), pitch: 0, toesFlat: false, stance: 0, load: 1 },
      };
    });

    this.coat = Object.keys(b)
      .filter((n) => n.startsWith('Coat'))
      .map((name) => ({ name, bone: b[name], value: 0 }));

    this._a = { ankle: new Vector3(), pitch: 0, toesFlat: false };
    this._b = { ankle: new Vector3(), pitch: 0, toesFlat: false };
    this._hipQ = new Quaternion();
    this._pelvis = { yaw: 0, roll: 0, sway: 0, tilt: 0 };
    this.bake();
  }

  pelvisMotion(p) {
    const o = this.o;
    const n = this._pelvis;
    n.yaw = -o.hipYaw * Math.cos(TAU * p);
    n.roll = o.hipDrop * Math.cos(TAU * (p - 0.2));
    n.sway = o.hipSway * Math.cos(TAU * (p - 0.3));
    n.tilt = o.lean * 0.5 + 1.2 * DEG * Math.cos(4 * Math.PI * (p - 0.1));
    this._hipQ.setFromEuler(_euler.set(n.tilt, n.yaw, n.roll, 'YXZ'));
    return n;
  }

  /** Solve the pelvis height over one cycle, then fit a smooth two-bump curve through it. */
  bake(samples = 256) {
    const h = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const p = i / samples;
      const { sway } = this.pelvisMotion(p);
      for (const leg of this.legs) this.footPose(leg, (p + (leg.sign > 0 ? 0 : 0.5)) % 1, leg.pose);
      h[i] = this.solvePelvisHeight(sway);
    }
    const contact = Math.round((this.o.stanceFraction / 2) * samples);
    const keys = [0, contact, samples / 2, (contact + samples / 2) % samples];
    let best = null;
    for (let peak = 0.24; peak <= 0.4; peak += 0.005) {
      const wave = (i) => Math.cos(4 * Math.PI * (i / samples - peak));
      for (let amp = 0.004; amp <= 0.018; amp += 0.0005) {
        let mid = Infinity;
        for (let i = 0; i < samples; i++) mid = Math.min(mid, h[i] - amp * wave(i));
        const cost = keys.reduce((s, i) => s + (h[i] - mid - amp * wave(i)) ** 2, 0);
        if (!best || cost < best.cost) best = { cost, mid, amp, peak };
      }
    }
    const { mid, amp, peak } = best;
    this.pelvisCurve = Float32Array.from({ length: samples }, (_, i) => mid + amp * Math.cos(4 * Math.PI * (i / samples - peak)));
  }

  pelvisHeight(p) {
    const c = this.pelvisCurve;
    const n = c.length;
    const x = p * n;
    const i = Math.floor(x) % n;
    const f = x - Math.floor(x);
    return c[i] * (1 - f) + c[(i + 1) % n] * f;
  }

  update(dt) {
    dt = Math.min(dt, 1 / 20);
    this.time += dt * this.speed;
    const o = this.o;
    const b = this.bones;
    const p = (((this.time / o.period) % 1) + 1) % 1;

    for (const bone of Object.values(b)) bone.quaternion.identity();

    const { yaw, roll, sway, tilt } = this.pelvisMotion(p);
    for (const leg of this.legs) this.footPose(leg, (p + (leg.sign > 0 ? 0 : 0.5)) % 1, leg.pose);
    b.Hips.position.set(this.restHips.x + sway, this.pelvisHeight(p), this.restHips.z);
    b.Hips.quaternion.copy(this._hipQ);

    // spine counter-rotates the pelvis so the shoulders stay calm
    const breathe = Math.sin(TAU * p * 2 + 0.6) * 0.5 * DEG;
    b.Spine.quaternion.setFromEuler(_euler.set(o.lean * 0.4 - tilt * 0.6 + breathe, -yaw * 0.55, -roll * 0.6, 'YXZ'));
    b.Chest.quaternion.setFromEuler(_euler.set(o.lean * 0.3, -yaw * 0.6, -roll * 0.3, 'YXZ'));
    b.UpperChest.quaternion.setFromEuler(_euler.set(-breathe * 0.5, -yaw * 0.45, -roll * 0.1, 'YXZ'));
    const residual = yaw * (1 - 0.55 - 0.6 - 0.45);
    b.Neck.quaternion.setFromEuler(_euler.set(-o.lean * 0.4, -residual * 0.5, 0, 'YXZ'));
    const nod = Math.cos(4 * Math.PI * (p - 0.08)) * 0.7 * DEG;
    b.Head.quaternion.setFromEuler(_euler.set(o.headTilt - o.lean * 0.5 + nod, -residual * 0.5, 0, 'YXZ'));

    // arms swing opposite to the legs, elbows bend more on the forward swing
    for (const [side, s] of [['Left', 1], ['Right', -1]]) {
      const phase = -s * Math.cos(TAU * (p - 0.04));
      const swing = o.armSwing * phase;
      const forward = Math.max(0, phase);
      b[`${side}Shoulder`].quaternion.setFromEuler(_euler.set(-swing * 0.12, 0, 0));
      b[`${side}UpperArm`].quaternion.setFromEuler(_euler.set(-swing, s * 1.5 * DEG, s * 3 * DEG));
      b[`${side}LowerArm`].quaternion.setFromEuler(_euler.set(-(7 * DEG + 13 * DEG * forward), 0, 0));
      const lag = -s * Math.cos(TAU * (p - 0.13));
      b[`${side}Hand`].quaternion.setFromEuler(_euler.set(-o.armSwing * 0.3 * lag - 4 * DEG, 0, 0));
    }

    this.armature.updateWorldMatrix(true, true);
    for (const leg of this.legs) this.solveLeg(leg);

    // coat panels follow the thighs with a little lag
    const k = 1 - Math.exp(-dt * 8);
    const [left, right] = this.legs.map((l) => l.swing * o.coatFollow);
    for (const c of this.coat) {
      const isLeft = c.name.endsWith('L');
      const own = isLeft ? left : right;
      const other = isLeft ? right : left;
      let target;
      if (c.name.startsWith('CoatFront')) target = 0.55 * Math.max(own, 0) + 0.25 * Math.min(own, 0);
      else if (c.name.startsWith('CoatSide')) target = 0.38 * own + 0.06 * other;
      else target = 0.25 * Math.max(own, 0) + 0.6 * Math.min(own, 0) + 0.1 * Math.min(other, 0);
      c.value += (target - c.value) * k;
      c.bone.quaternion.setFromEuler(_euler.set(-c.value - tilt * 0.5, -yaw * 0.3, (isLeft ? 1 : -1) * Math.abs(c.value) * 0.12));
    }
  }

  /** Planted foot: heel strike → flat → roll onto the ball of the foot. t is 0–1 through the stance. */
  stancePose(leg, t, out) {
    const o = this.o;
    const x = leg.sign * o.track;
    const z = o.stride * (1 - 2 * t);
    out.toesFlat = false;
    if (t < 0.16) {
      const pitch = o.heelStrikePitch * (1 - smooth(0, 0.16, t));
      const pivot = _v.set(x, 0, z - leg.heelToAnkle.z);
      out.ankle.copy(leg.heelToAnkle).applyQuaternion(_q.setFromAxisAngle(AXIS_X, -pitch)).add(pivot);
      out.pitch = pitch;
    } else if (t < 0.55) {
      out.ankle.set(x, leg.ankleY, z);
      out.pitch = 0;
    } else {
      const pitch = -o.toeOffPitch * smooth(0.55, 1, t) ** 1.25;
      const pivot = _v.set(x, 0, z + leg.ballForward);
      out.ankle.copy(leg.ballToAnkle).applyQuaternion(_q.setFromAxisAngle(AXIS_X, -pitch)).add(pivot);
      out.pitch = pitch;
      out.toesFlat = true;
    }
    return out;
  }

  footPose(leg, t, out) {
    const o = this.o;
    const sf = o.stanceFraction;
    if (t < sf) {
      const s = t / sf;
      this.stancePose(leg, s, out);
      out.stance = s;
      out.load = 1 - smooth(0.82, 0.99, s);
      return out;
    }
    // swing: travel from toe-off back to the next heel strike, lifting the foot clear of the floor
    const s = (t - sf) / (1 - sf);
    const from = this.stancePose(leg, 1, this._a);
    const to = this.stancePose(leg, 0, this._b);
    const ease = smooth(0, 1, s) * 0.85 + s * 0.15;
    out.ankle.lerpVectors(from.ankle, to.ankle, ease);
    out.ankle.y = lerp(from.ankle.y, to.ankle.y, s)
      + o.heelFlick * gauss(s, 0.27, 0.17) * smooth(0, 0.12, s)
      + o.toeClearance * Math.sin(Math.PI * s);
    out.pitch = lerp(from.pitch, to.pitch, smooth(0.02, 0.9, s));
    out.toesFlat = false;
    out.stance = -1;
    out.load = smooth(0.4, 0.75, s);
    return out;
  }

  solvePelvisHeight(sway) {
    const o = this.o;
    const twoAC = 2 * this.legs[0].a * this.legs[0].c;
    const heights = [];
    let lowest = Infinity;
    for (const leg of this.legs) {
      const pose = leg.pose;
      if (pose.load <= 0) continue;
      const s = pose.stance;
      const knee = s < 0
        ? 2 * DEG
        : o.stanceKnee + o.loadingKnee * gauss(s, 0.2, 0.12) + o.preSwingKnee * smooth(0.48, 1, s) ** 1.5;
      const reach2 = leg.a * leg.a + leg.c * leg.c + twoAC * Math.cos(knee);
      const hip = _v.copy(leg.hipOffset).applyQuaternion(this._hipQ);
      const dx = this.restHips.x + sway + hip.x - pose.ankle.x;
      const dz = this.restHips.z + hip.z - pose.ankle.z;
      const y = pose.ankle.y + Math.sqrt(Math.max(0.01, reach2 - dx * dx - dz * dz)) - hip.y + (1 - pose.load) * 0.25;
      heights.push(y);
      lowest = Math.min(lowest, y);
    }
    if (!heights.length) return this.bones.Hips.position.y;
    let sum = 0;
    let weight = 0;
    for (const y of heights) {
      const w = Math.exp(-(y - lowest) / 0.012); // soft minimum: the shorter leg carries the body
      sum += y * w;
      weight += w;
    }
    return Math.min(sum / weight, this.restHips.y + 0.016);
  }

  /** Two-bone IK: hip → knee → ankle, knee pointing forward (with toe-out), then orient foot and toes. */
  solveLeg(leg) {
    const o = this.o;
    const pose = leg.pose;
    const arm = this.armature;
    const target = pose.ankle.clone().applyMatrix4(arm.matrixWorld);
    const hip = leg.upper.getWorldPosition(new Vector3());
    const scale = arm.matrixWorld.getMaxScaleOnAxis();
    const A = leg.a * scale;
    const C = leg.c * scale;
    const toTarget = target.clone().sub(hip);
    const dist = clamp(toTarget.length(), Math.abs(A - C) + 1e-4, (A + C) * 0.9995);
    const dir = toTarget.normalize();
    const cosA = (A * A + dist * dist - C * C) / (2 * A * dist);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const toe = leg.sign * o.toeOut;
    const pole = new Vector3(Math.sin(toe), 0, Math.cos(toe)).transformDirection(arm.matrixWorld);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();

    const knee = hip.clone().addScaledVector(dir, A * cosA).addScaledVector(pole, A * sinA);
    const ankle = hip.clone().addScaledVector(dir, dist);

    const parentQ = leg.upper.parent.getWorldQuaternion(new Quaternion());
    const parentInv = parentQ.clone().invert();
    const thighQ = new Quaternion()
      .setFromUnitVectors(leg.thighRest.clone().applyQuaternion(parentQ), knee.clone().sub(hip).normalize())
      .multiply(parentQ);
    leg.upper.quaternion.copy(parentInv).multiply(thighQ);

    const shinQ = new Quaternion()
      .setFromUnitVectors(leg.shinRest.clone().applyQuaternion(thighQ), ankle.clone().sub(knee).normalize())
      .multiply(thighQ);
    leg.lower.quaternion.copy(thighQ).invert().multiply(shinQ);

    const armQ = arm.getWorldQuaternion(new Quaternion());
    const footQ = new Quaternion()
      .setFromAxisAngle(AXIS_Y, toe)
      .multiply(_q.setFromAxisAngle(AXIS_X, -pose.pitch))
      .premultiply(armQ);
    leg.foot.quaternion.copy(shinQ).invert().multiply(footQ);

    if (pose.toesFlat) {
      // keep the toes on the floor while the heel rolls up
      const flat = new Quaternion().setFromAxisAngle(AXIS_Y, toe).premultiply(armQ);
      leg.toes.quaternion.copy(footQ).invert().multiply(flat);
    } else {
      leg.toes.quaternion.identity();
    }

    const local = knee.clone().sub(hip).normalize().applyQuaternion(parentInv);
    leg.swing = Math.atan2(local.z, -local.y) - leg.restAngle;
  }
}
