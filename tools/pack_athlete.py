"""把 Quaternius 的 Universal Base Characters（男体）+ 发型 + Universal Animation Library 的少量动作
裁剪、压缩成一个 GLB：src/ui/render3d/assets/athlete.glb。只读数据文件，不执行任何下载来的脚本。

用法（输入目录必须是各自独立的新目录，见 docs/credits.md）：
  python -I tools/pack_athlete.py <base目录> <hair目录> <UAL1_Standard.glb> <输出.glb>
需要 Pillow。输出可复现。
"""
import json
import struct
import sys
import io
from pathlib import Path
from PIL import Image

base_dir, hair_dir, ual_path, out_path = [Path(p) for p in sys.argv[1:5]]

KEEP_CLIPS = ['A_TPose', 'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land',
              'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Hit_Chest']
HAIRS = ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Beard']
KEEP_ATTR = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']
CT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TYPE_N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_glb(p):
    d = Path(p).read_bytes()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack('<I', d[off:off + 4])[0]
    return j, d[off + 8:off + 8 + bl]


def load_gltf(p):
    j = json.loads(Path(p).read_text(encoding='utf8'))
    return j, (Path(p).parent / j['buffers'][0]['uri']).read_bytes()


out_bin = bytearray()
out = {'asset': {'version': '2.0', 'generator': 'final-buzzer tools/pack_athlete.py (Quaternius CC0 data)'},
       'accessors': [], 'bufferViews': [], 'images': [], 'textures': [], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
       'materials': [], 'meshes': [], 'nodes': [], 'skins': [], 'animations': []}


def align4():
    while len(out_bin) % 4:
        out_bin.append(0)


def add_view(data, target=None):
    align4()
    out['bufferViews'].append({'buffer': 0, 'byteOffset': len(out_bin), 'byteLength': len(data), **({'target': target} if target else {})})
    out_bin.extend(data)
    return len(out['bufferViews']) - 1


def read_acc(j, b, ai):
    a = j['accessors'][ai]
    bv = j['bufferViews'][a['bufferView']]
    n = TYPE_N[a['type']]
    es = CT_SIZE[a['componentType']] * n
    stride = bv.get('byteStride', es)
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = b''.join(b[start + i * stride:start + i * stride + es] for i in range(a['count']))
    return a, raw


def add_acc(a, raw, target=None, minmax=True):
    out_a = {'bufferView': add_view(raw, target), 'componentType': a['componentType'], 'count': a['count'], 'type': a['type']}
    for k in ('min', 'max', 'normalized'):
        if k in a and minmax:
            out_a[k] = a[k]
    out['accessors'].append(out_a)
    return len(out['accessors']) - 1


def add_image(path, size, fmt, quality=88):
    im = Image.open(path).convert('RGB')
    if size:
        im = im.resize((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    if fmt == 'JPEG':
        im.save(buf, 'JPEG', quality=quality, optimize=True)
    else:
        im.save(buf, 'PNG', optimize=True)
    out['images'].append({'bufferView': add_view(buf.getvalue()), 'mimeType': 'image/jpeg' if fmt == 'JPEG' else 'image/png', 'name': Path(path).stem})
    out['textures'].append({'sampler': 0, 'source': len(out['images']) - 1})
    return len(out['textures']) - 1


# ---- 骨架与身体 ----
body, body_bin = load_gltf(base_dir / 'Superhero_Male_FullBody.gltf')
# 节点：沿用身体的全部节点（含骨骼）
out['nodes'] = json.loads(json.dumps(body['nodes']))
names = [n['name'] for n in out['nodes']]
out['skins'] = [{'joints': body['skins'][0]['joints'], 'name': 'Armature'}]
ibm_a, ibm_raw = read_acc(body, body_bin, body['skins'][0]['inverseBindMatrices'])
out['skins'][0]['inverseBindMatrices'] = add_acc(ibm_a, ibm_raw, minmax=False)
out['skins'][0]['skeleton'] = body['nodes'].index(next(n for n in body['nodes'] if n['name'] == 'root'))

# 贴图
t_skin_light = add_image(base_dir / 'T_Superhero_Male_Light.png', 1024, 'JPEG', 86)
t_skin_dark = add_image(base_dir / 'T_Superhero_Male_Dark.png', 1024, 'JPEG', 86)
t_normal = add_image(base_dir / 'T_Superhero_Male_Normal.png', 1024, 'JPEG', 90)
t_eye = add_image(base_dir / 'T_Eye_Brown.png', 256, 'PNG')
t_hair = add_image(hair_dir / 'T_Hair_1_BaseColor.png', 512, 'JPEG', 88)

out['materials'] = [
    {'name': 'Hair', 'pbrMetallicRoughness': {'baseColorTexture': {'index': t_hair}, 'metallicFactor': 0, 'roughnessFactor': 0.8}, 'doubleSided': True},
    {'name': 'Eyes', 'pbrMetallicRoughness': {'baseColorTexture': {'index': t_eye}, 'metallicFactor': 0, 'roughnessFactor': 0.35}, 'doubleSided': True},
    {'name': 'SkinLight', 'pbrMetallicRoughness': {'baseColorTexture': {'index': t_skin_light}, 'metallicFactor': 0, 'roughnessFactor': 0.62}, 'normalTexture': {'index': t_normal, 'scale': 0.8}},
    {'name': 'SkinDark', 'pbrMetallicRoughness': {'baseColorTexture': {'index': t_skin_dark}, 'metallicFactor': 0, 'roughnessFactor': 0.62}, 'normalTexture': {'index': t_normal, 'scale': 0.8}},
]
MAT = {'hair': 0, 'eyes': 1, 'skinL': 2, 'skinD': 3}


def add_prim(j, b, prim, mat):
    attrs = {}
    for k in KEEP_ATTR:
        if k not in prim['attributes']:
            continue
        a, raw = read_acc(j, b, prim['attributes'][k])
        attrs[k] = add_acc(a, raw, 34962)
    a, raw = read_acc(j, b, prim['indices'])
    return {'attributes': attrs, 'indices': add_acc(a, raw, 34963), 'material': mat}


def add_mesh_node(name, mesh_idx, parent_name):
    out['nodes'].append({'name': name, 'mesh': mesh_idx, 'skin': 0})
    p = next(n for n in out['nodes'] if n['name'] == parent_name)
    p.setdefault('children', []).append(len(out['nodes']) - 1)


# 身体：Face(眉毛)、Face.001(眼睛)、躯干。
for m in body['meshes']:
    mat = {'Face': MAT['hair'], 'Face.001': MAT['eyes']}.get(m['name'], MAT['skinL'])
    out['meshes'].append({'name': {'Face': 'brows', 'Face.001': 'eyes'}.get(m['name'], 'body'), 'primitives': [add_prim(body, body_bin, m['primitives'][0], mat)]})
# 发型
for h in HAIRS:
    hj, hb = load_gltf(hair_dir / f'{h}.gltf')
    out['meshes'].append({'name': h.lower(), 'primitives': [add_prim(hj, hb, hj['meshes'][0]['primitives'][0], MAT['hair'])]})
    add_mesh_node(h.lower(), len(out['meshes']) - 1, 'Armature')

# 深肤色贴图：GLTFLoader 只加载被网格引用的材质，所以挂一个看不见的单三角形网格承载它（运行时取走材质后移除）。
tri = struct.pack('<9f', 0, 0, 0, 0.001, 0, 0, 0, 0.001, 0)
pa = add_acc({'componentType': 5126, 'count': 3, 'type': 'VEC3', 'min': [0, 0, 0], 'max': [0.001, 0.001, 0]}, tri, 34962)
out['meshes'].append({'name': 'dark_ref', 'primitives': [{'attributes': {'POSITION': pa}, 'material': MAT['skinD']}]})
out['nodes'].append({'name': 'dark_ref', 'mesh': len(out['meshes']) - 1})
body['scenes'][0]['nodes'].append(len(out['nodes']) - 1)

# ---- 动作 ----
uj, ub = load_glb(ual_path)
unames = [n['name'] for n in uj['nodes']]
oidx = {n: i for i, n in enumerate(names)}
rest = {n['name']: n for n in body['nodes']}
urest = {n['name']: n for n in uj['nodes']}
skip = ('index_', 'middle_', 'pinky_', 'ring_', 'thumb_', '_leaf')
pel_ratio = rest['pelvis']['translation'][2] / urest['pelvis']['translation'][2]


def keep_bone(nm, clip=''):
    if clip == 'A_TPose':  # 手型取自 A_TPose 的手指旋转（放松的张开手）
        return '_leaf' not in nm
    return not any(s in nm for s in skip)


for clip in KEEP_CLIPS:
    a = next(x for x in uj['animations'] if x['name'] == clip)
    chans, samps, cache = [], [], {}
    for c in a['channels']:
        nm = unames[c['target']['node']]
        path = c['target']['path']
        if nm not in oidx or not keep_bone(nm, clip):
            continue
        if path == 'scale':
            continue
        if path == 'translation' and nm != 'pelvis':
            continue
        s = a['samplers'][c['sampler']]
        key = (s['input'], 'in')
        if key not in cache:
            ia, iraw = read_acc(uj, ub, s['input'])
            cache[key] = add_acc(ia, iraw)
        oa, oraw = read_acc(uj, ub, s['output'])
        if path == 'translation':
            vals = list(struct.unpack('<%df' % (len(oraw) // 4), oraw))
            vals = [v * pel_ratio for v in vals]
            oraw = struct.pack('<%df' % len(vals), *vals)
            oa = dict(oa)
            oa.pop('min', None)
            oa.pop('max', None)
        samps.append({'input': cache[key], 'output': add_acc(oa, oraw, minmax=(path != 'translation')), 'interpolation': 'LINEAR'})
        chans.append({'sampler': len(samps) - 1, 'target': {'node': oidx[nm], 'path': path}})
    out['animations'].append({'name': clip, 'channels': chans, 'samplers': samps})

# ---- 输出 ----
out['scenes'] = [{'nodes': body['scenes'][0]['nodes']}]
out['scene'] = 0
out['buffers'] = [{'byteLength': len(out_bin)}]
align4()
js = json.dumps(out, separators=(',', ':')).encode('utf8')
while len(js) % 4:
    js += b' '
glb = b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(out_bin)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(out_bin)) + b'BIN\x00' + bytes(out_bin)
out_path.parent.mkdir(parents=True, exist_ok=True)
out_path.write_bytes(glb)
print('wrote', out_path, len(glb), 'bytes; json', len(js), 'bin', len(out_bin), 'clips', len(out['animations']))
