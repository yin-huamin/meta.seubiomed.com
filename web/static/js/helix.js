// Static illustration. Project two helical ribbons onto the header; sort by
// depth so the rungs and the far strand sit behind the foreground dots.
const canvas = document.getElementById("helix");
const ctx = canvas.getContext("2d");
const width = 850, height = 268;
const scale = 2;
canvas.width = width * scale;
canvas.height = height * scale;
ctx.scale(scale, scale);
const tau = 2 * Math.PI;
let seed = 12345;
function random() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}

function dot(x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  ctx.fill();
}

// Distant molecular bonds and particles.
for (let n = 0; n < 22; n++) {
  let x = random() * width, y = random() * height;
  const radius = 15 + random() * 20;
  ctx.strokeStyle = "rgba(50,157,188,.15)";
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 3 * i + .3;
    ctx.lineTo(x + radius * Math.cos(a), y + radius * Math.sin(a));
  }
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = "rgba(20,158,175,.21)";
  dot(x + radius * Math.cos(.3), y + radius * Math.sin(.3), 2.8);
}
for (let n = 0; n < 1050; n++) {
  ctx.fillStyle = n % 3 ? "#10abae" : "#228ad2";
  ctx.globalAlpha = .1 + .35 * random();
  dot(random() * width, random() * height, .38 + Math.pow(random(), 6) * 2.4);
}

const points = [];
function strand(t, angle, radius) {
  const phase = t / 464 * tau + angle - .55;
  const y = radius * Math.sin(phase), z = Math.cos(phase);
  return { x: t + y * .28 + z * 18, y: 132 - (t - 484) * .27 + y, z };
}
function particle(x, y, z, size, opacity, blue) {
  if (x < -3 || x > width + 3 || y < -3 || y > height + 3) return;
  points.push({ x, y, z, size, opacity, blue });
}
for (let t = -36; t < width + 80; t += 14) {
  const a = strand(t, 0, 82), b = strand(t, Math.PI, 82);
  for (let i = 0; i <= 36; i++) {
    const p = i / 36;
    const x = a.x + p * (b.x - a.x), y = a.y + p * (b.y - a.y);
    particle(x, y, a.z * (1 - 2 * p), 1.45, .66, p);
    particle(x + 2.3, y, a.z * (1 - 2 * p), .83, .48, p);
  }
}
for (let arm = 0; arm < 2; arm++) {
  for (let t = -30; t < width + 70; t += 3.35) {
    for (let i = 0; i < 14; i++) {
      const offset = i - 6.5;
      const { x, y, z } = strand(t, arm * Math.PI + offset * .024, 82 + offset * 2.75);
      const size = (1.28 + z * .38) * (1.04 - Math.abs(offset) * .038);
      const blue = .5 + .44 * Math.sin(t * .013 + arm * Math.PI + offset * .08);
      particle(x, y, z, size, .94, blue);
      if (random() < .43) {
        particle(x + (random() - .5) * 34, y + (random() - .5) * 40, z,
          random() * 1.25, .36, blue);
      }
    }
  }
}
points.sort((a, b) => a.z - b.z);
for (const p of points) {
  ctx.globalAlpha = p.opacity * (.72 + .28 * p.z);
  ctx.fillStyle = "rgb(" + Math.round(4 + p.blue * 17) + "," +
    Math.round(177 - p.blue * 60 - p.z * 19) + "," + Math.round(163 + p.blue * 43) + ")";
  dot(p.x, p.y, p.size);
}
