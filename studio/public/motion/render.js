export const WIDTH = 960
export const HEIGHT = 540
export const project = ([x, y], direction, distance) => [
  x + Math.cos(direction) * distance,
  y + Math.sin(direction) * distance,
]

const ink = '#103f38'
const mint = '#d3f2e6'
const accent = '#dbef8c'
const skin = '#edae82'
const shadow = '#c68363'
const shirt = '#8fd6b8'
const dark = '#082f2c'
const pants = '#236159'
const direction = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0])

function disk(ctx, [x, y], radius, fill) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
}

function line(ctx, a, b, width, color) {
  ctx.lineCap = 'round'
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.moveTo(...a)
  ctx.lineTo(...b)
  ctx.stroke()
}

// Tapered limbs rotate around the same joints as the measured points.
function segment(ctx, a, b, start, end, color) {
  const normal = direction(a, b) + Math.PI / 2
  ctx.beginPath()
  ctx.moveTo(...project(a, normal, start))
  ctx.lineTo(...project(b, normal, end))
  ctx.lineTo(...project(b, normal, -end))
  ctx.lineTo(...project(a, normal, -start))
  ctx.fillStyle = color
  ctx.fill()
  disk(ctx, a, start, color)
  disk(ctx, b, end, color)
}

function arm(ctx, shoulder, elbow, wrist, scale = 1, fill = skin) {
  const along = direction(elbow, wrist)
  const sleeve = project(shoulder, direction(shoulder, elbow), 64 * scale)
  segment(ctx, shoulder, elbow, 26 * scale, 18 * scale, fill)
  segment(ctx, elbow, wrist, 19 * scale, 12 * scale, fill)
  segment(ctx, wrist, project(wrist, along, 35 * scale), 15 * scale, 10 * scale, fill)
  const thumb = project(wrist, along - 0.83, 21 * scale)
  line(ctx, wrist, thumb, 10 * scale, fill)
  line(ctx, thumb, project(thumb, along + 0.36, 12 * scale), 10 * scale, fill)
  const upper = direction(shoulder, sleeve)
  segment(ctx, shoulder, sleeve, 31 * scale, 27 * scale, '#7dc9ac')
  line(
    ctx,
    project(sleeve, upper + 1.57, -26 * scale),
    project(sleeve, upper + 1.57, 26 * scale),
    3 * scale,
    mint,
  )
}

function head(ctx, [x, y], scale, side) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  segment(ctx, [0, 24], [-3, 64], 23, 25, shadow)
  segment(ctx, [0, -8], [side ? 12 : 0, 20], 41, 32, skin)
  if (side) {
    segment(ctx, [34, 0], [46, 10], 7, 4, skin)
    disk(ctx, [-12, -22], 37, dark)
    segment(ctx, [-28, -23], [-30, 15], 18, 14, dark)
    segment(ctx, [0, -31], [30, -39], 23, 16, dark)
    disk(ctx, [-6, 3], 9, skin)
    line(ctx, [26, -3], [30, -3], 4, dark)
    line(ctx, [34, 27], [41, 25], 2.5, '#9a523d')
  } else {
    segment(ctx, [-28, -28], [25, -33], 18, 20, dark)
    segment(ctx, [-17, -34], [15, -44], 22, 20, dark)
    disk(ctx, [-39, 4], 8, skin)
    disk(ctx, [39, 4], 8, skin)
    line(ctx, [-20, 0], [-16, 0], 4, dark)
    line(ctx, [16, 0], [20, 0], 4, dark)
    line(ctx, [0, 5], [-4, 15], 3, shadow)
    line(ctx, [-4, 15], [2, 15], 3, shadow)
    ctx.beginPath()
    ctx.arc(0, 15, 14, Math.PI * 0.28, Math.PI * 0.72)
    ctx.lineWidth = 2.5
    ctx.strokeStyle = '#9a523d'
    ctx.stroke()
  }
  ctx.restore()
}

function shoe(ctx, ankle, angle, color) {
  const heel = project(ankle, angle, 14)
  const toe = project(heel, angle - 1.51, 50)
  segment(ctx, ankle, heel, 13, 14, color)
  segment(ctx, heel, toe, 15, 11, color)
  line(ctx, project(heel, angle, 13), project(toe, angle, 10), 5, mint)
}

function seated(ctx, { base, joint, end }) {
  line(ctx, [213, 507], [765, 507], 2, '#488176')
  line(ctx, [286, 338], [265, 501], 11, '#568f82')
  line(ctx, [418, 338], [449, 501], 11, '#568f82')
  line(ctx, [252, 174], [274, 332], 16, '#568f82')
  line(ctx, [267, 342], [443, 342], 17, '#90bcaa')
  const farAnkle = [476, 475]
  segment(ctx, [488, 302], farAnkle, 25, 15, dark)
  shoe(ctx, farAnkle, Math.PI / 2, '#8bb6aa')
  segment(ctx, [329, 150], base, 45, 35, shirt)
  head(ctx, [340, 79], 0.76, true)
  segment(ctx, base, joint, 36, 25, pants)
  segment(ctx, joint, end, 25, 15, pants)
  shoe(ctx, end, direction(joint, end), '#94d4bc')
  arm(ctx, [319, 145], [313, 241], [403, 268], 0.71)
}

function standing(ctx, pose, front) {
  const { base, joint, end } = pose
  if (front) {
    arm(ctx, [376, 185], [350, 305], [337, 422], 1, shadow)
    segment(ctx, [407, 443], [397, 550], 54, 53, pants)
    segment(ctx, [489, 443], [498, 550], 54, 53, pants)
    segment(ctx, [448, 230], [448, 352], 89, 79, shirt)
    ctx.fillStyle = shirt
    ctx.fillRect(369, 350, 158, 77)
    line(ctx, [369, 426], [527, 426], 5, mint)
    line(ctx, [382, 189], [516, 189], 65, shirt)
    head(ctx, [451, 95], 1, false)
    arm(ctx, joint, end, project(end, direction(joint, end) + 0.1, 113))
  } else {
    segment(ctx, [392, 440], [412, 553], 67, 60, pants)
    segment(ctx, [401, 218], [392, 356], 72, 65, shirt)
    ctx.fillStyle = shirt
    ctx.fillRect(327, 352, 130, 77)
    line(ctx, [327, 428], [457, 428], 5, mint)
    head(ctx, [413, 94], 1, true)
    arm(ctx, base, joint, end, 1.09)
  }
}

function overlay(ctx, [a, pivot, c], angle) {
  if (!pivot) return
  const start = direction(pivot, a)
  const finish = direction(pivot, c)
  const span = Math.atan2(Math.sin(finish - start), Math.cos(finish - start))
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(...pivot)
  ctx.arc(...pivot, 53, start, start + span, span < 0)
  ctx.closePath()
  ctx.fillStyle = '#dbef8c66'
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.lineWidth = 3
  ctx.stroke()
  for (const point of [a, c]) {
    line(ctx, point, pivot, 8, ink)
    line(ctx, point, pivot, 4, accent)
  }
  for (const point of [a, pivot, c]) {
    disk(ctx, point, 12, dark)
    disk(ctx, point, 8, accent)
  }
  const labelAngle =
    start + Math.sign(span || 1) * Math.max(1.35 - Math.abs(span), Math.abs(span) / 2)
  const [x, y] = project(pivot, labelAngle, 94)
  ctx.font = 'bold 28px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 8
  ctx.strokeStyle = dark
  ctx.fillStyle = mint
  const labelX = Math.max(44, Math.min(ctx.canvas.width - 44, x))
  const labelY = Math.max(20, Math.min(ctx.canvas.height - 20, y))
  ctx.strokeText(angle + '°', labelX, labelY)
  ctx.fillText(angle + '°', labelX, labelY)
  ctx.restore()
}

export function drawSubject(ctx, exerciseId, pose) {
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  if (exerciseId === 'knee') seated(ctx, pose)
  else standing(ctx, pose, exerciseId === 'raise')
}

export function drawReplay(ctx, exerciseId, pose, angle) {
  drawSubject(ctx, exerciseId, pose)
  overlay(ctx, [pose.base, pose.joint, pose.end], angle)
  ctx.fillStyle = mint
  ctx.font = '600 25px system-ui'
  ctx.fillText('Sample replay', 30, 48)
}

export function drawInference(ctx, source, { joints, angle }) {
  ctx.drawImage(source, 0, 0)
  overlay(
    ctx,
    joints.map(({ x, y }) => [x * WIDTH, y * HEIGHT]),
    angle,
  )
  ctx.fillStyle = mint
  ctx.font = '600 25px system-ui'
  ctx.fillText('Sample · Model tracking', 30, 48)
}

// Both surfaces use object-fit: contain. Draw only joint feedback on the layer
// above the native video so the patient sees the camera while the model loads.
export function drawCamera(ctx, video, { joints, angle, hand }) {
  const { videoWidth, videoHeight } = video
  const scale = Math.min(1, WIDTH / Math.max(videoWidth, videoHeight))
  const width = Math.max(1, Math.round(videoWidth * scale))
  const height = Math.max(1, Math.round(videoHeight * scale))
  if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
    ctx.canvas.width = width
    ctx.canvas.height = height
  }
  ctx.clearRect(0, 0, width, height)
  const projectPoint = ({ x, y }) => [(video.dataset.mirrored === 'false' ? x : 1 - x) * width, y * height]
  const limb = joints.map(projectPoint)
  if (hand && limb.length === 3) {
    const wrist = projectPoint(hand)
    line(ctx, limb[2], wrist, 6, ink)
    line(ctx, limb[2], wrist, 3, accent)
    disk(ctx, wrist, 7, accent)
  }
  overlay(ctx, limb, angle)
}
