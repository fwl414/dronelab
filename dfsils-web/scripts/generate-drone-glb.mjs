#!/usr/bin/env node
/**
 * 生成 public/models/mavlab_drone_v1.glb
 *
 * 按参考图重建一架碳纤维四旋翼：
 *  - 八边形蜂窝镂空碳板上/下板 + 黄色支撑柱
 *  - 圆管碳纤机臂（带编织螺旋纹、金属箍）
 *  - 黑色辐条电机 + 细长双叶桨
 *  - 顶部米白色飞控模块（黑色排针、蓝色接插件）、后部 GPS
 *  - 长条浅灰起落架 + 黑色端头、机腹云台相机、编织线缆
 *
 * 节点命名与 src/components/lab/DroneModel.tsx 的匹配规则一致：
 * prop_FR / prop_FL / prop_BR / prop_BL，确保四支桨都能被独立识别。
 *
 * 用法（在 dfsils-web 目录下）：
 *   node scripts/generate-drone-glb.mjs
 *   或 npm run generate:model
 */

import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = resolve(SCRIPT_DIR, '../public/models/mavlab_drone_v1.glb');

/**
 * GLTFExporter 的二进制导出依赖 FileReader，Node 没有这个全局对象。
 * 这里补一个只实现 ArrayBuffer 读取的最小版本，足够导出无贴图的 GLB。
 */
class NodeFileReader {
  constructor() {
    this.result = null;
    this.onloadend = null;
    this.onerror = null;
  }

  readAsArrayBuffer(blob) {
    blob
      .arrayBuffer()
      .then((buffer) => {
        this.result = buffer;
        this.onloadend?.();
      })
      .catch((error) => this.onerror?.(error));
  }

  readAsDataURL(blob) {
    blob
      .arrayBuffer()
      .then((buffer) => {
        const mime = blob.type || 'application/octet-stream';
        this.result = `data:${mime};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onloadend?.();
      })
      .catch((error) => this.onerror?.(error));
  }
}

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = NodeFileReader;
}

/** 参考图取色：炭黑碳板、黑色电机、灰黑细长桨、米白飞控、黄色柱、浅灰起落架 */
const MATERIALS = {
  carbon: new THREE.MeshStandardMaterial({ color: '#2a2c2f', metalness: 0.32, roughness: 0.52 }),
  carbonDark: new THREE.MeshStandardMaterial({ color: '#17181a', metalness: 0.3, roughness: 0.6 }),
  motor: new THREE.MeshStandardMaterial({ color: '#131416', metalness: 0.55, roughness: 0.42 }),
  motorRing: new THREE.MeshStandardMaterial({ color: '#2c2e32', metalness: 0.7, roughness: 0.32 }),
  prop: new THREE.MeshStandardMaterial({ color: '#2c2e31', metalness: 0.12, roughness: 0.52 }),
  propCw: new THREE.MeshStandardMaterial({ color: '#3b3d42', metalness: 0.12, roughness: 0.52 }),
  /** 碳板表面的斜纹条带：略亮、略光，靠高光断点表现编织 */
  carbonWeave: new THREE.MeshStandardMaterial({ color: '#41454b', metalness: 0.46, roughness: 0.35 }),
  /** 机臂第二股螺旋：与 carbonDark 交错出现编织套管感 */
  braidLight: new THREE.MeshStandardMaterial({ color: '#33363a', metalness: 0.4, roughness: 0.42 }),
  cream: new THREE.MeshStandardMaterial({ color: '#e6e2d4', metalness: 0.06, roughness: 0.48 }),
  brass: new THREE.MeshStandardMaterial({ color: '#a8842f', metalness: 0.9, roughness: 0.35 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#d9b41c', metalness: 0.2, roughness: 0.42 }),
  blue: new THREE.MeshStandardMaterial({ color: '#2f56c9', metalness: 0.25, roughness: 0.4 }),
  leg: new THREE.MeshStandardMaterial({ color: '#c3c5c8', metalness: 0.25, roughness: 0.44 }),
  steel: new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.85, roughness: 0.28 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#0e0f11', metalness: 0.05, roughness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({ color: '#0a0f18', metalness: 0.75, roughness: 0.1 }),
};

/** 桨位与 DroneModel 的程序化模型共用同一套坐标（x 右、z 前） */
const ROTOR_XZ = 1.32;
const MOTOR_BASE_Y = 0.5;
const ARM_ROOT = 0.4;

const ROTORS = [
  {
    propId: 'prop_fr',
    nodeName: 'prop_FR',
    position: [ROTOR_XZ, MOTOR_BASE_Y, ROTOR_XZ],
    clockwise: false,
    spin: 0.42,
  },
  {
    propId: 'prop_fl',
    nodeName: 'prop_FL',
    position: [-ROTOR_XZ, MOTOR_BASE_Y, ROTOR_XZ],
    clockwise: true,
    spin: -0.68,
  },
  {
    propId: 'prop_br',
    nodeName: 'prop_BR',
    position: [ROTOR_XZ, MOTOR_BASE_Y, -ROTOR_XZ],
    clockwise: true,
    spin: 1.12,
  },
  {
    propId: 'prop_bl',
    nodeName: 'prop_BL',
    position: [-ROTOR_XZ, MOTOR_BASE_Y, -ROTOR_XZ],
    clockwise: false,
    spin: -0.24,
  },
];

/** 统一开启阴影标记，导出后由 drei/three 的光照系统接管 */
function markShadows(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** 模型不贴图，UV 只会白白增大 GLB，直接移除 */
function stripUv(geometry) {
  geometry.deleteAttribute('uv');
  return geometry;
}

function addBox(parent, size, material, position, rotation = [0, 0, 0], name) {
  const mesh = markShadows(new THREE.Mesh(stripUv(new THREE.BoxGeometry(...size)), material));
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addRoundedBox(parent, size, radius, material, position, rotation = [0, 0, 0], name) {
  // segments=2 足够表现倒角，且顶点数远低于默认的高细分
  const geometry = stripUv(new RoundedBoxGeometry(size[0], size[1], size[2], 2, radius));
  const mesh = markShadows(new THREE.Mesh(geometry, material));
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addCylinder(parent, radii, height, segments, material, position, rotation = [0, 0, 0], name) {
  const geometry = stripUv(new THREE.CylinderGeometry(radii[0], radii[1], height, segments));
  const mesh = markShadows(new THREE.Mesh(geometry, material));
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addTorus(parent, radii, material, position, rotation = [0, 0, 0], name) {
  const geometry = stripUv(new THREE.TorusGeometry(radii[0], radii[1], 6, 18));
  const mesh = markShadows(new THREE.Mesh(geometry, material));
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addSphere(parent, radius, material, position, name) {
  const mesh = markShadows(new THREE.Mesh(stripUv(new THREE.SphereGeometry(radius, 10, 8)), material));
  mesh.position.set(...position);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** 沿任意两点放一段圆柱（机臂、起落架、线缆套管） */
function addTubeBetween(parent, start, end, radiusStart, radiusEnd, segments, material, name) {
  const direction = end.clone().sub(start);
  const length = direction.length();
  if (length < 1e-4) return null;
  const geometry = stripUv(new THREE.CylinderGeometry(radiusEnd, radiusStart, length, segments));
  const mesh = markShadows(new THREE.Mesh(geometry, material));
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** 在管件的 t0~t1 区间套一段同轴套环（金属箍 / 黑色端头） */
function addCollar(parent, start, end, t0, t1, radius, material, name) {
  const from = start.clone().lerp(end, t0);
  const to = start.clone().lerp(end, t1);
  return addTubeBetween(parent, from, to, radius, radius, 12, material, name);
}

/**
 * 碳管表面的编织螺旋纹：绕轴旋转的细管，替代贴图。
 * 同一根机臂调用两次（turns 一正一负、相位错开），
 * 两股螺旋在管面交叉，形成碳纤编织套管的观感。
 */
function addBraidSeam(parent, start, end, radiusStart, radiusEnd, turns, options = {}) {
  const { phase = 0, tubeRadius = 0.004, material = MATERIALS.carbonDark } = options;
  const axis = end.clone().sub(start);
  const length = axis.length();
  const direction = axis.clone().normalize();
  const helper = Math.abs(direction.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const normalA = new THREE.Vector3().crossVectors(direction, helper).normalize();
  const normalB = new THREE.Vector3().crossVectors(direction, normalA).normalize();

  const steps = 52;
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = phase + t * turns * Math.PI * 2;
    const r = radiusStart * (1 - t) + radiusEnd * t + 0.0038;
    const point = start.clone().addScaledVector(axis, t);
    point.addScaledVector(normalA, Math.cos(angle) * r);
    point.addScaledVector(normalB, Math.sin(angle) * r);
    points.push(point);
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const geometry = stripUv(new THREE.TubeGeometry(curve, steps, tubeRadius, 4, false));
  const mesh = markShadows(new THREE.Mesh(geometry, material));
  parent.add(mesh);
  return { mesh, length };
}

/** 六边形镂空：参考图碳板上是一整片蜂窝孔 */
function hexHole(centerX, centerY, radius) {
  const path = new THREE.Path();
  for (let i = 0; i < 6; i += 1) {
    const angle = Math.PI / 6 + (i * Math.PI) / 3;
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
  return path;
}

/** 八边形切角轮廓（参考图的机架外形） */
function chamferedShape(halfX, halfZ, chamfer) {
  const shape = new THREE.Shape();
  shape.moveTo(-halfX + chamfer, -halfZ);
  shape.lineTo(halfX - chamfer, -halfZ);
  shape.lineTo(halfX, -halfZ + chamfer);
  shape.lineTo(halfX, halfZ - chamfer);
  shape.lineTo(halfX - chamfer, halfZ);
  shape.lineTo(-halfX + chamfer, halfZ);
  shape.lineTo(-halfX, halfZ - chamfer);
  shape.lineTo(-halfX, -halfZ + chamfer);
  shape.closePath();
  return shape;
}

/** 带蜂窝镂空的碳板：shape 平铺在 XZ 平面，板厚沿 y */
function addCarbonPlate(parent, options) {
  const {
    halfX,
    halfZ,
    chamfer,
    thickness,
    y,
    holeRadius,
    stepX,
    stepZ,
    material,
    name,
  } = options;

  const shape = chamferedShape(halfX, halfZ, chamfer);
  // 记录孔位的世界坐标：shape 在 (x, y) 平面，rotateX(-90°) 后 shape.y 映射为 -z
  const holes = [];
  let row = 0;
  for (let z = -halfZ + 0.1; z <= halfZ - 0.1 + 1e-6; z += stepZ, row += 1) {
    const offset = row % 2 === 0 ? 0 : stepX / 2;
    for (let x = -halfX + 0.11 + offset; x <= halfX - 0.11 + 1e-6; x += stepX) {
      // 切角区域不放孔，避免孔洞穿出轮廓
      if (Math.abs(x) > halfX - 0.13 && Math.abs(z) > halfZ - 0.13) continue;
      shape.holes.push(hexHole(x, z, holeRadius));
      holes.push({ x, z: -z });
    }
  }

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y, 0);

  const mesh = markShadows(new THREE.Mesh(stripUv(geometry), material));
  if (name) mesh.name = name;
  parent.add(mesh);
  return { mesh, holes, holeRadius, topY: y + thickness, halfX, halfZ, chamfer };
}

/**
 * 碳板表面的编织纹：±45° 两族细条带，沿线做半平面裁剪（八边形轮廓）
 * 与圆区间扣除（蜂窝孔、立柱），最终合成一份 BufferGeometry。
 * 两族条带抬升不同高度，交叉处形成编织的高低层次。
 */
function addCarbonWeave(parent, plate, options = {}) {
  const { spacing = 0.052, width = 0.022, material = MATERIALS.carbonWeave, name = 'carbon_weave' } = options;
  const { holes, holeRadius, topY, halfX, halfZ, chamfer, exclude = [] } = plate;

  const inset = 0.014;
  const hx = halfX - inset;
  const hz = halfZ - inset;
  const diag = halfX + halfZ - chamfer - inset * Math.SQRT2;
  // 半平面约束 a*x + b*z <= c，内缩后求条带中心线的 t 区间
  const planes = [
    [1, 0, hx],
    [-1, 0, hx],
    [0, 1, hz],
    [0, -1, hz],
    [1, 1, diag],
    [1, -1, diag],
    [-1, 1, diag],
    [-1, -1, diag],
  ];

  const cuts = holes.map((hole) => ({ x: hole.x, z: hole.z, r: holeRadius + 0.008 }));
  for (const item of exclude) cuts.push(item);

  const positions = [];
  const normals = [];
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();

  const families = [
    { angle: Math.PI / 4, lift: 0.0012 },
    { angle: -Math.PI / 4, lift: 0.0026 },
  ];

  for (const family of families) {
    u.set(Math.cos(family.angle), 0, Math.sin(family.angle));
    v.set(-Math.sin(family.angle), 0, Math.cos(family.angle));
    const sMax = hx * Math.abs(v.x) + hz * Math.abs(v.z);
    const count = Math.floor((sMax * 2) / spacing);

    for (let index = 0; index <= count; index += 1) {
      const s = -sMax + (index + 0.5) * spacing;
      if (Math.abs(s) >= sMax) continue;

      let tMin = -Infinity;
      let tMax = Infinity;
      for (const [a, b, c] of planes) {
        const coef = a * u.x + b * u.z;
        const limit = c - s * (a * v.x + b * v.z);
        if (Math.abs(coef) < 1e-9) {
          if (limit < 0) {
            tMin = Infinity;
            tMax = -Infinity;
            break;
          }
          continue;
        }
        const t = limit / coef;
        if (coef > 0) tMax = Math.min(tMax, t);
        else tMin = Math.max(tMin, t);
      }
      if (tMax - tMin < 0.02) continue;

      // 蜂窝孔与立柱：按中心线到圆圆心的垂距扣除一段 t 区间
      const blocked = [];
      for (const cut of cuts) {
        const distance = Math.abs(cut.x * v.x + cut.z * v.z - s);
        if (distance >= cut.r) continue;
        const center = cut.x * u.x + cut.z * u.z;
        const half = Math.sqrt(cut.r * cut.r - distance * distance);
        const from = Math.max(tMin, center - half);
        const to = Math.min(tMax, center + half);
        if (to > from) blocked.push([from, to]);
      }
      blocked.sort((left, right) => left[0] - right[0]);

      const spans = [];
      let cursor = tMin;
      for (const [from, to] of blocked) {
        if (from > cursor) spans.push([cursor, from]);
        cursor = Math.max(cursor, to);
      }
      if (cursor < tMax) spans.push([cursor, tMax]);

      const y = topY + family.lift;
      for (const [from, to] of spans) {
        if (to - from < 0.016) continue;
        const inner = s - width / 2;
        const outer = s + width / 2;
        const corners = [
          [u, v, from, inner],
          [u, v, from, outer],
          [u, v, to, outer],
          [u, v, to, inner],
        ].map(([dirU, dirV, t, offset]) =>
          new THREE.Vector3(
            dirU.x * t + dirV.x * offset,
            y,
            dirU.z * t + dirV.z * offset,
          ),
        );

        // 保证正面朝上，否则默认单面材质从上方看不见
        const normal = new THREE.Vector3()
          .subVectors(corners[1], corners[0])
          .cross(new THREE.Vector3().subVectors(corners[2], corners[0]));
        if (normal.y < 0) corners.reverse();

        for (const vertex of [corners[0], corners[1], corners[2], corners[0], corners[2], corners[3]]) {
          positions.push(vertex.x, vertex.y, vertex.z);
          normals.push(0, 1, 0);
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));

  const mesh = markShadows(new THREE.Mesh(geometry, material));
  mesh.name = name;
  parent.add(mesh);
  return mesh;
}

/** 细长双叶桨叶：根部窄、中段宽、桨尖收细，并沿展向做一点扭转 */
function createBladeGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0.055, -0.048);
  shape.lineTo(0.055, 0.05);
  shape.bezierCurveTo(0.26, 0.078, 0.52, 0.088, 0.7, 0.062);
  shape.quadraticCurveTo(0.88, 0.04, 0.97, 0.008);
  shape.lineTo(0.97, -0.008);
  shape.quadraticCurveTo(0.88, -0.036, 0.7, -0.056);
  shape.bezierCurveTo(0.52, -0.078, 0.26, -0.064, 0.055, -0.048);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 8,
    steps: 1,
  });
  // 平放到 XZ 平面：桨盘水平，厚度沿 y
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -0.006, 0);

  // 沿展向扭转，形成真实桨叶的迎角
  const position = geometry.attributes.position;
  const vertex = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    vertex.fromBufferAttribute(position, i);
    const ratio = Math.min(Math.abs(vertex.x) / 0.97, 1);
    const angle = 0.2 * (0.25 + 0.75 * ratio);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    position.setY(i, vertex.y * cos - vertex.z * sin);
    position.setZ(i, vertex.y * sin + vertex.z * cos);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/** 顶部飞控：米白色模块 + 两排黑色排针 + 蓝色接插件 */
function buildFlightController(parent) {
  for (const [x, z] of [
    [0.1, 0.14],
    [-0.1, 0.14],
    [0.1, -0.14],
    [-0.1, -0.14],
  ]) {
    addCylinder(parent, [0.016, 0.016], 0.04, 10, MATERIALS.steel, [x, 0.478, z]);
  }

  addRoundedBox(parent, [0.26, 0.075, 0.34], 0.012, MATERIALS.cream, [0, 0.525, 0], [0, 0, 0], 'fc_module');

  // 两排黑色排针 + 金色针脚
  for (const x of [0.058, -0.058]) {
    addBox(parent, [0.032, 0.022, 0.2], MATERIALS.carbonDark, [x, 0.573, 0]);
    for (let i = 0; i < 5; i += 1) {
      addBox(parent, [0.01, 0.014, 0.01], MATERIALS.brass, [x, 0.59, -0.07 + i * 0.035]);
    }
  }

  // 蓝色接插件与米色排线座
  addBox(parent, [0.05, 0.038, 0.05], MATERIALS.blue, [0.085, 0.55, 0.14]);
  addBox(parent, [0.04, 0.038, 0.05], MATERIALS.blue, [-0.085, 0.55, 0.12]);
  addBox(parent, [0.09, 0.03, 0.02], MATERIALS.cream, [0, 0.552, -0.175]);
}

/** 后部 GPS：短桅杆 + 米白圆盘，作为独立教学锚点 */
function buildGps() {
  const gps = new THREE.Group();
  gps.name = 'gps_01';
  gps.position.set(0, 0.465, -0.46);

  addCylinder(gps, [0.01, 0.01], 0.07, 8, MATERIALS.steel, [0, 0.035, 0]);
  addCylinder(gps, [0.085, 0.09], 0.035, 18, MATERIALS.cream, [0, 0.085, 0]);
  addCylinder(gps, [0.068, 0.068], 0.012, 18, MATERIALS.carbonDark, [0, 0.107, 0]);

  return gps;
}

/** 机腹云台：悬挂支架 + 黑色相机 + 镜头，仍然是“飞控”的一部分 */
function buildGimbal(parent) {
  addBox(parent, [0.03, 0.09, 0.08], MATERIALS.carbonDark, [0.13, 0.29, 0.2]);
  addBox(parent, [0.03, 0.09, 0.08], MATERIALS.carbonDark, [-0.13, 0.29, 0.2]);
  addBox(parent, [0.29, 0.035, 0.06], MATERIALS.carbonDark, [0, 0.255, 0.2]);
  addCylinder(parent, [0.045, 0.045], 0.05, 12, MATERIALS.motor, [0.1, 0.225, 0.2], [0, 0, Math.PI / 2]);

  addRoundedBox(parent, [0.19, 0.15, 0.15], 0.02, MATERIALS.motor, [0, 0.19, 0.235]);
  addCylinder(parent, [0.062, 0.062], 0.055, 18, MATERIALS.carbonDark, [0, 0.19, 0.32], [Math.PI / 2, 0, 0]);
  addTorus(parent, [0.062, 0.008], MATERIALS.steel, [0, 0.19, 0.347]);
  addCylinder(parent, [0.045, 0.045], 0.012, 18, MATERIALS.glass, [0, 0.19, 0.352], [Math.PI / 2, 0, 0]);
}

/** 四条浅灰起落架长管，带黑色固定卡箍与端头 */
function buildLandingGear(parent) {
  const feet = [
    [0.34, 0.32],
    [-0.34, 0.32],
    [0.34, -0.32],
    [-0.34, -0.32],
  ];
  for (const [x, z] of feet) {
    const start = new THREE.Vector3(x, 0.334, z);
    const end = new THREE.Vector3(x * 1.92, 0.004, z * 1.92);
    addTubeBetween(parent, start, end, 0.034, 0.03, 12, MATERIALS.leg, 'landing_tube');
    addCollar(parent, start, end, 0.0, 0.07, 0.042, MATERIALS.carbonDark, 'landing_clamp');
    addCollar(parent, start, end, 0.93, 1.0, 0.034, MATERIALS.rubber, 'landing_cap');
    addSphere(parent, 0.031, MATERIALS.rubber, [end.x, end.y, end.z]);
  }
}

/** 四根从机架走向机臂的编织线缆 */
function buildCables(parent) {
  for (const rotor of ROTORS) {
    const sx = Math.sign(rotor.position[0]);
    const sz = Math.sign(rotor.position[2]);
    const points = [
      new THREE.Vector3(sx * 0.12, 0.4, sz * 0.1),
      new THREE.Vector3(sx * 0.34, 0.35, sz * 0.3),
      new THREE.Vector3(sx * 0.72, 0.385, sz * 0.66),
      new THREE.Vector3(sx * 1.06, 0.46, sz * 1.02),
    ];
    const curve = new THREE.CatmullRomCurve3(points);
    const geometry = stripUv(new THREE.TubeGeometry(curve, 26, 0.011, 5, false));
    const mesh = markShadows(new THREE.Mesh(geometry, MATERIALS.carbonDark));
    mesh.name = `cable_${rotor.nodeName.slice(-2)}`;
    parent.add(mesh);
  }
}

/** 机身：碳板机架、电池、四根圆管机臂、飞控、云台、起落架与线缆 */
function buildBody() {
  const body = new THREE.Group();
  body.name = 'fc_01';

  const topPlateOptions = {
    halfX: 0.7,
    halfZ: 0.58,
    chamfer: 0.24,
    thickness: 0.035,
    y: 0.43,
    holeRadius: 0.062,
    stepX: 0.18,
    stepZ: 0.17,
    material: MATERIALS.carbon,
    name: 'frame_top',
  };
  const bottomPlateOptions = {
    halfX: 0.5,
    halfZ: 0.42,
    chamfer: 0.18,
    thickness: 0.028,
    y: 0.32,
    holeRadius: 0.045,
    stepX: 0.15,
    stepZ: 0.14,
    material: MATERIALS.carbonDark,
    name: 'frame_bottom',
  };

  const topPlate = addCarbonPlate(body, topPlateOptions);
  const bottomPlate = addCarbonPlate(body, bottomPlateOptions);

  // 碳板顶面的 ±45° 编织纹；飞控固定柱与黄色支撑柱位置需要挖空
  addCarbonWeave(
    body,
    {
      ...topPlate,
      exclude: [
        { x: 0.1, z: 0.14, r: 0.035 },
        { x: -0.1, z: 0.14, r: 0.035 },
        { x: 0.1, z: -0.14, r: 0.035 },
        { x: -0.1, z: -0.14, r: 0.035 },
      ],
    },
    { name: 'frame_top_weave' },
  );
  addCarbonWeave(
    body,
    {
      ...bottomPlate,
      exclude: [
        { x: 0.32, z: 0.24, r: 0.05 },
        { x: -0.32, z: 0.24, r: 0.05 },
        { x: 0.32, z: -0.24, r: 0.05 },
        { x: -0.32, z: -0.24, r: 0.05 },
      ],
    },
    { spacing: 0.046, width: 0.018, name: 'frame_bottom_weave' },
  );

  // 黄色支撑柱（参考图里上下板之间的醒目黄件）
  for (const [x, z] of [
    [0.32, 0.24],
    [-0.32, 0.24],
    [0.32, -0.24],
    [-0.32, -0.24],
  ]) {
    addCylinder(body, [0.032, 0.032], 0.09, 12, MATERIALS.yellow, [x, 0.385, z], [0, 0, 0], 'standoff_yellow');
  }

  // 下板电池 + 两条绑带
  addRoundedBox(body, [0.44, 0.09, 0.3], 0.02, MATERIALS.carbonDark, [0, 0.272, -0.02], [0, 0, 0], 'battery');
  addBox(body, [0.46, 0.1, 0.02], MATERIALS.rubber, [0, 0.272, 0.075]);
  addBox(body, [0.46, 0.1, 0.02], MATERIALS.rubber, [0, 0.272, -0.115]);

  // 四根圆管机臂：从机架下方伸到电机座，带编织螺旋纹和金属箍
  for (const rotor of ROTORS) {
    const [x, , z] = rotor.position;
    const start = new THREE.Vector3(Math.sign(x) * ARM_ROOT, 0.405, Math.sign(z) * ARM_ROOT);
    const end = new THREE.Vector3(x * 0.985, 0.49, z * 0.985);

    addTubeBetween(body, start, end, 0.058, 0.048, 16, MATERIALS.carbon, `arm_${rotor.nodeName.slice(-2)}`);
    // 两股反向螺旋交叠成编织套管
    addBraidSeam(body, start, end, 0.058, 0.048, 5.4, { tubeRadius: 0.0038 });
    addBraidSeam(body, start, end, 0.058, 0.048, -5.4, {
      phase: Math.PI / 2,
      tubeRadius: 0.0038,
      material: MATERIALS.braidLight,
    });
    addCollar(body, start, end, 0.72, 0.8, 0.062, MATERIALS.brass, 'arm_ring');
    addCollar(body, start, end, 0.94, 1.0, 0.054, MATERIALS.carbonDark, 'arm_end');
  }

  buildFlightController(body);
  buildGimbal(body);
  buildLandingGear(body);
  buildCables(body);

  return body;
}

/** 单个桨位：辐条电机 + 独立命名的双叶桨组（prop_FR 等） */
function buildRotor(rotor) {
  const [x, y, z] = rotor.position;
  const motor = new THREE.Group();
  motor.name = `motor_01_${rotor.nodeName.slice(-2)}`;
  motor.position.set(x, y, z);

  // 安装座、定子底座、钟壳底环
  addCylinder(motor, [0.155, 0.155], 0.045, 18, MATERIALS.carbonDark, [0, 0.012, 0], [0, 0, 0], 'motor_mount');
  addCylinder(motor, [0.115, 0.13], 0.05, 18, MATERIALS.motor, [0, 0.06, 0]);
  addCylinder(motor, [0.17, 0.17], 0.022, 24, MATERIALS.motor, [0, 0.105, 0]);

  // 钟壳外圈 + 六根辐条，做出参考图的镂空电机
  addTorus(motor, [0.163, 0.02], MATERIALS.motorRing, [0, 0.145, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    addBox(
      motor,
      [0.145, 0.016, 0.022],
      MATERIALS.motorRing,
      [Math.cos(angle) * 0.075, 0.145, Math.sin(angle) * 0.075],
      [0, -angle, 0],
    );
  }

  // 顶环、桨毂座、桨轴
  addCylinder(motor, [0.135, 0.135], 0.018, 20, MATERIALS.motor, [0, 0.172, 0]);
  addCylinder(motor, [0.05, 0.06], 0.075, 16, MATERIALS.motorRing, [0, 0.205, 0]);
  addCylinder(motor, [0.014, 0.014], 0.08, 10, MATERIALS.steel, [0, 0.265, 0]);

  // 桨叶必须挂在独立命名的 group 上，DroneModel 靠节点名定位四桨锚点
  const prop = new THREE.Group();
  prop.name = rotor.nodeName;
  prop.position.set(0, 0.285, 0);
  prop.rotation.y = Math.atan2(-z, x) + rotor.spin;

  const bladeMaterial = rotor.clockwise ? MATERIALS.propCw : MATERIALS.prop;
  const bladeGeometry = createBladeGeometry();
  for (const spin of [0, Math.PI]) {
    const blade = new THREE.Group();
    blade.rotation.y = spin;
    const mesh = markShadows(new THREE.Mesh(bladeGeometry, bladeMaterial));
    blade.add(mesh);
    prop.add(blade);
  }
  addCylinder(prop, [0.05, 0.045], 0.05, 16, MATERIALS.carbonDark, [0, 0.006, 0], [0, 0, 0], 'prop_hub');
  addCylinder(prop, [0.032, 0.032], 0.026, 6, MATERIALS.steel, [0, 0.044, 0], [0, 0, 0], 'prop_nut');

  motor.add(prop);
  return motor;
}

function buildDrone() {
  const drone = new THREE.Group();
  drone.name = 'MAVLab_Drone_v1';

  drone.add(buildBody());
  for (const rotor of ROTORS) drone.add(buildRotor(rotor));
  drone.add(buildGps());

  return drone;
}

/** 与 DroneModel 一致：从节点名识别四支桨（prop_FL / PropFR_01 等） */
function matchPropId(name) {
  const normalized = name.toLowerCase().replace(/[^a-z]/g, '');
  const index = normalized.indexOf('prop');
  if (index < 0) return null;
  const rest = normalized.slice(index + 4);
  if (/^(fl|lf|leftfront|frontleft)/.test(rest)) return 'prop_fl';
  if (/^(fr|rf|rightfront|frontright)/.test(rest)) return 'prop_fr';
  if (/^(bl|lb|leftback|backleft|leftrear|rearleft)/.test(rest)) return 'prop_bl';
  if (/^(br|rb|rightback|backright|rightrear|rearright)/.test(rest)) return 'prop_br';
  return null;
}

/** 导出后回读 GLB，确认四桨节点与锚点都存在，避免脚本“导出成功但不可用” */
async function verifyGlb(buffer) {
  const loader = new GLTFLoader();
  const gltf = await new Promise((resolveParse, rejectParse) => {
    loader.parse(buffer, '', resolveParse, rejectParse);
  });

  const anchors = {};
  const names = [];
  gltf.scene.traverse((child) => {
    if (child.name) names.push(child.name);
    const propId = matchPropId(child.name);
    if (!propId) return;
    const box = new THREE.Box3().setFromObject(child);
    const center = box.getCenter(new THREE.Vector3());
    anchors[propId] = {
      x: Number(center.x.toFixed(3)),
      y: Number((box.max.y + 0.08).toFixed(3)),
      z: Number(center.z.toFixed(3)),
    };
  });

  const missing = ROTORS.map((rotor) => rotor.propId).filter((id) => !anchors[id]);
  if (missing.length > 0) {
    throw new Error(`GLB 校验失败，缺少桨节点：${missing.join(', ')}`);
  }

  return { anchors, names };
}

async function main() {
  const scene = new THREE.Scene();
  scene.name = 'MAVLab_Scene';
  const drone = buildDrone();
  scene.add(drone);

  const beforeBox = new THREE.Box3().setFromObject(drone);
  const beforeSize = beforeBox.getSize(new THREE.Vector3());

  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(scene, { binary: true, onlyVisible: true });
  // GLTFLoader 只接受 ArrayBuffer（Node Buffer 会被当成已解析的 JSON 对象）
  const glbArrayBuffer =
    result instanceof ArrayBuffer ? result : new Uint8Array(result).buffer;
  const buffer = Buffer.from(glbArrayBuffer);

  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, buffer);

  const { anchors, names } = await verifyGlb(glbArrayBuffer);
  const file = await stat(OUTPUT_PATH);

  console.log(`[drone-glb] 已生成 ${OUTPUT_PATH}`);
  console.log(
    `[drone-glb] 文件大小 ${(file.size / 1024).toFixed(1)} KB；原始包围盒 ` +
      `${beforeSize.x.toFixed(2)} × ${beforeSize.y.toFixed(2)} × ${beforeSize.z.toFixed(2)}`,
  );
  console.log(`[drone-glb] 节点（${names.length} 个）：${names.join(', ')}`);
  console.log('[drone-glb] 四桨锚点（GLB 原始坐标，前端会再归一化）：');
  for (const rotor of ROTORS) {
    const anchor = anchors[rotor.propId];
    console.log(`  - ${rotor.propId}: x=${anchor.x}, y=${anchor.y}, z=${anchor.z}`);
  }
}

main().catch((error) => {
  console.error('[drone-glb] 生成失败：', error);
  process.exitCode = 1;
});
