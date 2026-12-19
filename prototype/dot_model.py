"""흰 조커 탐정 도트. blender --background --python prototype/dot_model.py [-- 저장폴더]"""
import bpy
from pathlib import Path
from math import sin, cos, pi, radians
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
bpy.context.preferences.filepaths.save_version = 0

def mat(name, rgb, metal=0, rough=.4):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb,1)
    m.metallic, m.roughness = metal, rough
    m.use_nodes = True
    shader = m.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb,1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    return m

ink = mat('Obsidian', (.012,.014,.022), .22, .29)
black = mat('Onyx', (.002,.0018,.003), .05, .5)
gold = mat('Honey_gold', (1,.515,.052), .43, .24)
glove = mat('Glove', (1,.95,.825), .02,.43)
shine = mat('Catchlight', (1,1,.96))
red = mat('Mouth_inside',(.083,.008,.016))
def group(name, parent=None, x=0,z=0,d=0):
    obj = bpy.data.objects.new(name,None)
    scene.collection.objects.link(obj)
    obj.parent=parent
    obj.location=(x,-d,z)
    obj.empty_display_size=.08
    return obj

def shape(name, parent, pts, x,z,d, depth, material,bevel=.012):
    # 정면 윤곽
    n=len(pts)
    verts=[(a,y,b) for y in [-depth/2,depth/2] for a,b in pts]
    faces=[tuple(range(n)),tuple(reversed(range(n,2*n)))]
    faces.extend([(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    obj.location=(x,-d,z)
    obj.parent=parent
    mesh.materials.append(material)
    if bevel:
        b=obj.modifiers.new('Soft_edge','BEVEL')
        b.width=bevel
        b.segments=3
        b.limit_method='ANGLE'
        for p in mesh.polygons: p.use_smooth=True
        w=obj.modifiers.new('Normals','WEIGHTED_NORMAL')
        w.keep_sharp=True
    return obj

def rect(name,parent,x,z,d,w,h,r,depth,material,bevel):
    pts=[]
    for k,(a,b) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
        for i in range(9):
            theta=(k+i/8)*pi/2
            pts.append((a*(w/2-r)+r*cos(theta), b*(h/2-r)+r*sin(theta)))
    return shape(name,parent,pts,x,z,d,depth,material,bevel)

def oval(name, parent, x,z,d, rx,rz,rd, material, angle=0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12)
    obj=bpy.context.object
    obj.name=name
    obj.parent=parent
    obj.location=(x,-d,z)
    obj.scale=(rx,rd,rz)
    obj.rotation_euler.y=radians(angle)
    obj.data.materials.append(material)
    for p in obj.data.polygons: p.use_smooth=True
    return obj


# 따뜻한 백자 전면과 금박을 댄 모서리. 검은 조커와 같은 규격이다.
tile=mat('Pearl', (1,.927,.765), .035,.26)
edge=mat('Bisque', (.705,.528,.296), .15,.29)
jade=mat('Peacock', (.006,.228,.202), .12,.34)
velvet=mat('Velvet', (.005,.092,.10), .10,.43)
mint=mat('Mint',(.06,.66,.52),.09,.29)
dark=mat('Truffle',(.038,.012,.022),.02,.38)
pink=mat('Petal',(1,.272,.207),.03,.42)
bow=mat('Rose',(.79,.046,.096),.17,.32)
rose=mat('Raspberry',(.37,.012,.035),.1,.34)
iris=mat('Jade',(.002,.144,.142),.10,.18)
warm=mat('Soft_gold',(1,.64,.153),.44,.24)
enamel=mat('Enamel',(.0015,.035,.05),.14,.30)
dot=group('Dot')
body=group('Body',dot,0,-.05,0)
rect('Back',body,0,0,-.21,2.06,2.88,.32,.31,edge,.072)
rect('Gold_band',body,0,0,-.051,2.08,2.90,.32,.108,gold,.025)
rect('Front',body,0,0,.152,2.08,2.90,.32,.34,tile,.077)
rect('Joker',body,0,-.94,.331,.805,.145,.04,.044,ink,.015)

def outline(name,parent,pts,x,z,d,depth,material,bevel=.008):
    signed=sum(a*q-b*p for (a,b),(p,q) in zip(pts,pts[1:]+pts[:1]))
    return shape(name,parent,pts if signed>0 else pts[::-1],x,z,d,depth,material,bevel)

def arc(name,parent,x,z,d,rx,ry,thick,material,lo=0,hi=2*pi,n=32):
    # 3D 곡선에 둥근 단면을 입힌다.
    path=bpy.data.curves.new(name,'CURVE')
    path.dimensions='3D'
    path.bevel_depth=thick
    path.bevel_resolution=2
    path.use_fill_caps=True
    s=path.splines.new('POLY')
    loop=abs(hi-lo-2*pi)<.001
    s.points.add(n-1 if loop else n)
    for i,v in enumerate(s.points):
        theta=lo+i*(hi-lo)/n
        v.co=(rx*cos(theta),0,ry*sin(theta),1)
    s.use_cyclic_u=loop
    obj=bpy.data.objects.new(name,path)
    scene.collection.objects.link(obj)
    obj.location=(x,-d,z)
    obj.parent=parent
    obj.data.materials.append(material)
    return obj

def star(name,parent,x,z,d,size,material):
    pts=[((size if i%2==0 else size*.35)*cos(pi*i/4),
          (size if i%2==0 else size*.35)*sin(pi*i/4)*1.12) for i in range(8)]
    return outline(name,parent,pts,x,z,d,.026,material,.006)

def interval(a,b,n):
    return [a+i*(b-a)/n for i in range(n+1)]

# 살짝 올라간 눈꼬리와 두 겹의 옥색 눈동자
for side,sg in [('L',-1),('R',1)]:
    eye=group('Eye'+side,body,sg*.44,.246,.336)
    # 작은 화면에서도 감은 눈이 또렷하게 보이도록 눈꺼풀을 따로 둔다.
    lid=group('Lid'+side,body,sg*.44,.211,.387)
    arc('Wink'+side,lid,0,0,0,.303,.127,.036,dark,.17,pi-.17,24)
    oval('Eyeliner'+side,eye,0,.034,.008,.337,.332,.05,dark)
    oval('Sclera'+side,eye,0,.003,.033,.315,.301,.048,shine)
    for i in range(2):
        pts=[(sg*x,y) for x,y in [(.20,.258-.094*i),(.427+.016*i,.302-.131*i),(.358,.182-.106*i),(.25,.067-.07*i)]]
        outline('Lash'+side,eye,pts,0,0,.009,.032,dark)
    pupil=group('Look'+side,eye,-.023,-.003,.064)
    oval('Outer'+side,pupil,0,0,.003,.219,.272,.052,enamel)
    oval('Iris'+side,pupil,0,-.033,.019,.20,.22,.052,iris)
    oval('Pupil'+side,pupil,.002,.031,.045,.169,.202,.058,black)
    arc('Iris_glow'+side,pupil,0,-.02,.077,.145,.178,.019,mint,3.86,5.64,12)
    oval('Glint'+side,pupil,-.083,.117,.102,.065,.073,.02,shine)
    oval('Glint2'+side,pupil,.096,-.046,.106,.033,.031,.012,shine)
    brow=group('Brow'+side,body,sg*.448,.709,.355)
    pts=[(.293*cos(t),.044*sin(t)-.029*sg*cos(t)+(.092 if sg>0 else .06)*sin(t)**2)
         for t in interval(0,2*pi,28)[:-1]]
    outline('Arch'+side,brow,pts,0,0,0,.043,dark)
    oval('Rouge'+side,body,sg*.708,-.132,.327,.16,.060,.018,pink,sg*-9)
    oval('Freckle'+side,body,sg*.786,-.124,.346,.025,.019,.007,glove)
    oval('FreckleTiny'+side,body,sg*.71,-.142,.346,.016,.014,.006,glove)

mouth=group('Mouth',body,0,-.242,.357)
def smile(name,w,sag,thickness,z,d,material):
    pts=[(w*cos(t),thickness*sin(t)+.029*cos(t)-sag*sin(t)**2)
          for t in interval(0,2*pi,32)[:-1]]
    outline(name,mouth,pts,0,z,d,.023,material,.006)
smile('Smile',.323,.102,.133,0,0,red)
smile('Teeth',.274,.061,.045,.005,.018,shine)
smile('Tongue',.16,.024,.045,-.154,.021,pink)

# 한쪽으로 기울인 탐정 베레모와 점 모양 핀
cap=group('Beret',body,-.066,1.19,0)
cap.rotation_euler.y=radians(-9)
oval('Brim',cap,0,-.05,0,1.111,.232,.532,velvet)
oval('Piping',cap,0,-.008,.013,1.139,.21,.54,warm)
oval('Wool',cap,-.082,.178,0,1.243,.437,.687,jade)
oval('Button',cap,-.173,.62,0,.139,.098,.133,velvet,-14)
oval('Tip',cap,-.175,.682,.02,.11,.041,.106,warm,-14)
# 모자 장식은 리본과 모자 핀이 한 덩어리로 움직인다.
pin=group('Ribbon',cap,-.809,.062,.483)
pin.rotation_euler.y=radians(-13)
pin.rotation_euler.z=radians(15)
for side in [-1,1]:
    oval('Knot',pin,.18*side,.04,0,.23,.184,.115,bow,-18*side)
    oval('Pleat',pin,.192*side,.015,.078,.127,.044,.05,rose,16*side)
    pts=[(side*x,y) for x,y in [(.045,-.017),(.055,-.32),(.17,-.24),(.28,-.282),(.144,-.02)]]
    outline('Tail',pin,pts,0,0,-.036,.052,bow)
oval('Clip',pin,0,0,.114,.145,.145,.091,gold)
oval('Pearl',pin,0,0,.164,.094,.094,.063,glove)
star('HatStar',cap,.702,.142,.538,.15,warm)
star('HatDot',cap,.911,.261,.438,.064,warm)

# 돋보기는 손에 붙이고, 손잡이와 손가락을 앞뒤로 나눠 실제로 쥔 모양을 만든다.
hand=group('Hand',dot,1.57,-.55,.46)
oval('Cuff',hand,0,-.079,-.038,.229,.136,.197,jade)
oval('Cuff_edge',hand,0,-.008,-.024,.238,.099,.211,warm)
oval('Palm',hand,0,.214,-.035,.30,.284,.218,glove)
lens=group('Loupe',hand,.018,1.036,.081)
rect('Grip',lens,0,-.875,0,.168,.90,.071,.144,velvet,.027)
for height in [-1.29,-.574,-.493]:
    oval('Ferrule',lens,0,height,0,.119,.062,.119,gold)
arc('Glass_inner',lens,0,0,0,.411,.411,.052,velvet,n=48)
arc('Glass_frame',lens,0,0,0,.461,.461,.068,gold,n=48)
arc('Glass_bead',lens,0,0,.056,.456,.456,.018,warm,n=48)
glass=mat('Aqua_glass',(.063,.612,.696),.07,.21)
glass.diffuse_color=(.063,.612,.696,.19)
glass.node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value=.19
if hasattr(glass, 'surface_render_method'):glass.surface_render_method='BLENDED'
oval('Optic',lens,0,0,0,.398,.398,.032,glass)
arc('Gleam',lens,0,0,.038,.323,.323,.022,shine,1.78,2.745,12)
arc('Gleam2',lens,0,0,.038,.318,.318,.012,shine,4.945,5.545,9)
star('Glint',lens,.319,.336,.085,.121,shine)
spark=group('Spark',lens,.566,.562,.05)
star('Sparkle',spark,0,0,0,.124,warm)
for i in range(3):
    oval('GripDigit',hand,.10,.408-.132*i,.175,.174,.099,.12,glove,8)
oval('Thumb',hand,-.129,.318,.197,.118,.213,.13,glove,-39)

left=group('Wave',dot,-1.58,-.33,.35)
oval('LeftCuff',left,0,-.02,0,.217,.133,.175,jade)
oval('GoldCuff',left,0,.017,0,.229,.093,.188,warm)
oval('LeftPalm',left,0,.256,.01,.272,.281,.167,glove)
for i in range(3):
    oval('WaveDigit'+str(i),left,(i-1)*.17,.529-(i-1)**2*.069,.01,
         .099,.245,.114,glove,(i-1)*16)
oval('LeftThumb',left,.23,.276,.121,.109,.195,.105,glove,42)

# 어깨와 팔꿈치가 어긋나지 않도록 매 프레임 관절 양 끝을 맞춘다.
def link(name,radius):
    joint=group(name,dot)
    joint.rotation_mode='QUATERNION'
    oval(name+'Sleeve',joint,0,.5,0,radius,.685,radius,enamel)
    return joint
rig={}
for side,sg in [('L',-1),('R',1)]:
    rig[side]=[link(n+side,r) for n,r in [('Arm',.122),('Forearm',.127),('Thigh',.14),('Shin',.143)]]
    shoe=group('Boot'+side,dot,sg*.555,-2.175,0)
    shoe.rotation_euler.z=sg*.21
    oval('Sock',shoe,0,.048,0,.185,.154,.185,glove)
    oval('Anklet',shoe,0,.096,0,.2,.061,.198,warm)
    oval('Heel',shoe,0,-.09,.02,.30,.256,.325,velvet)
    oval('Toe',shoe,sg*.052,-.184,.239,.363,.205,.444,jade)
    oval('Band',shoe,sg*.031,-.074,.267,.253,.109,.134,warm)
    oval('Sole',shoe,sg*.044,-.339,.17,.392,.112,.529,enamel)
    oval('Welt',shoe,sg*.044,-.297,.17,.391,.057,.527,warm)
    star('ShoeStar',shoe,0,-.12,.663,.088,warm)

def key(obj,*fields):
    for field in fields:
        obj.keyframe_insert(field,frame=frame)
def connect(joint,start,end):
    delta=end-start
    joint.location=start
    rotation=delta.to_track_quat('Z','Y')
    if joint.rotation_quaternion.dot(rotation)<0:rotation.negate()
    joint.rotation_quaternion=rotation
    joint.scale.z=delta.length
    key(joint,'rotation_quaternion','scale','location')
def ease(t,start,end):
    u=min(1,max(0,(t-start)/(end-start)))
    return u*u*(3-2*u)
def pulse(t,a,b,c,d):
    return ease(t,a,b)-ease(t,c,d)

scene.frame_end=181
for frame in range(1,182):
    t=(frame-1)/30
    phase=2*pi*t/6
    wave=pulse(t,.14,.55,1.37,1.80)
    wink=pulse(t,.75,.90,1.21,1.38)
    inspect=pulse(t,2.31,3.07,4.29,4.99)
    blink=pulse(t,1.92,2,2.03,2.12)+pulse(t,4.67,4.74,4.78,4.88)
    nod=pulse(t,5.12,5.35,5.41,5.78)
    tilt=sin(phase*2)
    body.location=(.035*tilt,-.065*inspect,-.045+.048*sin(3*phase)+.07*wave-.087*nod)
    body.rotation_euler=(radians(-3+8*inspect+12*nod),radians(4+3*tilt+5*wave-10*inspect),radians(-10+5*tilt+11*inspect))
    key(body,'rotation_euler','location')
    body.update_tag()
    matrix=body.matrix_basis
    for side,sg in [('L',-1),('R',1)]:
        eye=bpy.data.objects['Eye'+side]
        closed=max(blink,wink if sg<0 else 0)
        eye.scale.z=max(.001,1-closed*1.15)
        eye.location.y=-.336+.245*ease(closed,.81,1)
        key(eye,'scale','location')
        lid=bpy.data.objects['Lid'+side]
        lid.scale=(max(.001,ease(closed,.71,.94)),)*3
        key(lid,'scale')
        look=bpy.data.objects['Look'+side]
        look.location.x=-.034+.065*inspect+.025*tilt
        key(look,'location')
        brow=bpy.data.objects['Brow'+side]
        brow.location.z=.712+.062*(wave if sg<0 else inspect)+.017*tilt
        key(brow,'location')
    mouth.scale.z=1+.10*tilt+.17*wave-.4*inspect+.2*nod
    key(mouth,'scale')
    left.location=(-1.56-.145*wave,-.302-.058*wave,-.406+.62*wave-.276*inspect+.052*tilt)
    left.rotation_euler=(.04, radians(-36+17*wave*sin(phase*11)-65*inspect),.08)
    key(left,'location','rotation_euler')
    angle=radians(10-36*inspect+3*tilt)
    hand.rotation_euler=(0,angle,0)
    rest=Vector((1.53,-.42,-.639+.052*tilt+.052*nod))
    aim=matrix@Vector((.44,-.93,.26))-hand.rotation_euler.to_matrix()@lens.location
    hand.location=rest.lerp(aim,inspect)
    key(hand,'location','rotation_euler')
    spark.scale=(1,)*3
    spark.scale*=.81+.19*sin(phase*5)+.55*nod
    spark.rotation_euler.y=phase
    key(spark,'scale','rotation_euler')
    for side,sg in [('L',-1),('R',1)]:
        arm,fore,thigh,shin=rig[side]
        shoulder=matrix@Vector((.903*sg,0,-.218))
        elbow=Vector((-1.317,-.025,-.788+.448*wave-.22*inspect)) if sg<0 else Vector((1.318-.018*inspect,-.113-.328*inspect,-.818-.188*inspect+.02*tilt))
        wrist=left if sg<0 else hand
        hip=matrix@Vector((.46*sg,0,-1.307))
        knee=Vector((sg*.538,-.105-.07*nod,-1.762+.026*sin(phase*3)))
        ankle=bpy.data.objects['Boot'+side].location
        connect(arm,shoulder,elbow)
        connect(fore,elbow,wrist.location)
        connect(thigh,hip,knee)
        connect(shin,knee,ankle)

# 뷰어가 첫 클립만 재생해도 표정과 관절이 같이 움직이도록 하나로 내보낸다.
scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.export_scene.gltf(filepath=str(root/'icons/dot.glb'),export_format='GLB',export_apply=True,
        export_animation_mode='SCENE',export_anim_scene_split_object=False,
        export_frame_range=True,export_optimize_animation_size=True)
import sys
if '--' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(sys.argv[sys.argv.index('--')+1])/'dot.blend'),compress=True)
