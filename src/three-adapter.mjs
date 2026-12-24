// Drive the named wheel nodes of an Eternite GLB loaded into Three.js.
// The car faces +Z, +Y is up, and positive steering turns toward +X (left).
export function createWheelController(model) {
  const wheels = [];
  model.traverse(node => {
    const match = /^(Steer|Axle)_(F|R|R2)(L|R)$/.exec(node.name);
    if (!match) return;
    const spin = node.children.find(child => /^Wheel_.*_Spin$/.test(child.name));
    if (!spin) throw new Error('Missing wheel spin node under ' + node.name);
    const radius = Number(node.userData.radius);
    if (!(radius > 0)) throw new Error('Invalid wheel radius on ' + node.name);
    wheels.push({ pivot: node, spin, radius, steer: match[1] === 'Steer',
      x: node.position.x, z: node.position.z, angle: 0 });
  });
  const front = wheels.filter(w => w.steer);
  const rear = wheels.filter(w => !w.steer);
  if (!front.length || !rear.length) throw new Error('Wheel hierarchy not found');
  const average = (list, key) => list.reduce((sum, item) => sum + item[key], 0) / list.length;
  const rearZ = average(rear, 'z');
  const wheelbase = average(front, 'z') - rearZ;
  if (!(wheelbase > 0)) throw new Error('Expected the vehicle front along +Z');
  let steering = 0;
  return {
    // speed is signed metres/second at the rear-axle centre.
    // targetSteer is the desired bicycle-model steering angle in radians.
    update(dt, speed, targetSteer) {
      if (!Number.isFinite(dt) || dt < 0 || !Number.isFinite(speed) || !Number.isFinite(targetSteer)) return;
      dt = Math.min(dt, 0.1);
      const target = Math.max(-0.50, Math.min(0.50, targetSteer));
      steering += (target - steering) * (1 - Math.exp(-dt / 0.10));
      const curvature = Math.tan(steering) / wheelbase;
      for (const w of wheels) {
        if (w.steer) {
          w.pivot.rotation.y = Math.abs(curvature) < 1e-6 ? 0 :
            Math.atan2(wheelbase * curvature, 1 - w.x * curvature);
        }
        // Approximate the distance traveled by each wheel around the turn.
        const pathFactor = Math.hypot(1 - w.x * curvature, (w.z - rearZ) * curvature);
        w.angle = (w.angle + speed * dt * pathFactor / w.radius) % (2 * Math.PI);
        w.spin.rotation.x = w.angle;
      }
    },
    get steering() { return steering; }
  };
}
