"""Cuts each pup pose into layers: the body, the tail, effects, and eyelids for blinking."""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageChops
import numpy as np
from scipy import ndimage

"""
Usage: python3 scripts/rig-pup.py public/brand/mascot public/brand/mascot/rig <debug-dir> \
         src/components/brand/pup-rig.ts
Writes each pose's layers to the rig folder, debug pictures (body tinted, tail red, marks blue,
reassembled beside it) to the debug folder, and the rig data the <Pup> reads to pup-rig.ts.
"""
SRC = Path(sys.argv[1]); OUT = Path(sys.argv[2]); DBG = Path(sys.argv[3])
TS = Path(sys.argv[4]) if len(sys.argv) > 4 else None
MIN_FX_PIXELS = 40
OUT.mkdir(parents=True, exist_ok=True); DBG.mkdir(parents=True, exist_ok=True)

# Percent coordinates. tail: polygon + pivot. fx: [kind, box(x0,y0,x1,y1)]. eyes: [cx, cy, r].
RIG = {
 "alert":     dict(motion="perk",   wag="fast", tail=[(1,70),(21,72),(24,82),(23,97),(1,98)], pivot=(22,86),
                   fx=[["flicker",(76,0,100,25)]], eyes=[(45,38,5)]),
 "back":      dict(motion="idle",   wag="none", tail=[(34,72),(45,74),(47,93),(34,96)], pivot=(46,86),
                   fx=[["twinkle",(0,24,9,35)],["flicker",(86,57,100,76)]], eyes=[]),
 "building":  dict(motion="work",   wag="slow", tail=[(0,64),(16,68),(18,94),(0,96)], pivot=(17,82),
                   fx=[["flicker",(87,51,100,69)]], eyes=[]),
 "confused":  dict(motion="tilt",   wag="slow", tail=[(14,63),(28,67),(31,92),(14,94)], pivot=(30,83),
                   fx=[["wiggle",(80,0,96,23)],["flicker",(87,17,100,33)],["spin",(0,17,21,39)]], eyes=[(56,43,5)]),
 "failed":    dict(motion="sigh",   wag="droop", tail=[(0,62),(13,65),(16,94),(0,96)], pivot=(15,80),
                   fx=[["pop",(75,0,100,28)],["flicker",(83,31,97,47)]], eyes=[]),
 "flying":    dict(motion="float",  wag="fast", tail=[(19,43),(32,46),(34,62),(19,63)], pivot=(32,56),
                   fx=[["flicker",(84,0,100,11)],["twinkle",(16,31,28,43)],["twinkle",(58,67,69,79)],["streak",(0,60,47,100)]], eyes=[]),
 "looking":   dict(motion="idle",   wag="slow", tail=[(0,71),(12,73),(15,94),(0,96)], pivot=(13,84),
                   fx=[["float",(61,0,100,49)],["flicker",(77,51,97,66)]], eyes=[]),
 "running":   dict(motion="gallop", wag="fast", tail=[(16,21),(30,23),(33,45),(16,46)], pivot=(30,40),
                   fx=[["streak",(0,48,19,70)]], eyes=[]),
 "sleeping":  dict(motion="snooze", wag="sleepy", tail=[(88,55),(100,55),(100,85),(89,83)], pivot=(89,78),
                   fx=[["zzz",(63,0,93,31)]], eyes=[]),
 "standing":  dict(motion="idle",   wag="slow", tail=[(0,47),(12,49),(15,69),(0,71)], pivot=(13,64),
                   fx=[["twinkle",(89,53,100,67)]], eyes=[(60,38,5)]),
 "stargazing":dict(motion="idle",   wag="slow", tail=[(0,63),(10,65),(14,89),(0,91)], pivot=(12,80),
                   fx=[["bob",(71,0,100,23)],["twinkle",(64,3,73,14)],["twinkle",(1,15,11,27)],["twinkle",(81,37,91,49)]], eyes=[(44,40,5)]),
 "success":   dict(motion="hop",    wag="fast", tail=[(7,48),(20,51),(23,73),(7,73)], pivot=(21,62),
                   fx=[["pop",(78,0,96,19)],["flicker",(93,0,100,21)],["streak",(0,79,17,96)]], eyes=[]),
 "thinking":  dict(motion="ponder", wag="slow", tail=[(0,67),(11,69),(16,93),(0,95)], pivot=(13,82),
                   fx=[["float",(67,0,100,29)],["pulse",(69,25,83,38)],["pulse",(68,36,75,41)]], eyes=[(41,45,5)]),
}

def px(pt, w, h): return (pt[0]*w/100, pt[1]*h/100)

def save(im, path):
    im.save(path, "WEBP", quality=88, method=6)

def crop_box(alpha_im, box_px):
    x0,y0,x1,y1 = [int(round(v)) for v in box_px]
    return alpha_im.crop((x0,y0,x1,y1)), (x0,y0,x1,y1)

def pct_box(b, w, h):
    x0,y0,x1,y1 = b
    return [round(x0/w*100,3), round(y0/h*100,3), round((x1-x0)/w*100,3), round((y1-y0)/h*100,3)]

manifest = {}
for pose, spec in RIG.items():
    im = Image.open(SRC / f"pup-{pose}.webp").convert("RGBA")
    w, h = im.size
    base = im.copy()
    entry = dict(size=[w,h], motion=spec["motion"], wag=spec["wag"], layers=[])
    a = np.array(im)

    # Tail: the polygon, cut from the body; its layer is a little larger and sits under the body.
    poly = [px(p,w,h) for p in spec["tail"]]
    m = Image.new("L", (w,h), 0); ImageDraw.Draw(m).polygon(poly, fill=255)
    mbig = m.filter(ImageFilter.MaxFilter(7))
    tail = Image.new("RGBA",(w,h),(0,0,0,0)); tail.paste(im,(0,0),mbig)
    bb = tail.getbbox()
    tcrop = tail.crop(bb)
    save(tcrop, OUT / f"pup-{pose}-tail.webp")
    pv = px(spec["pivot"],w,h)
    entry["tail"] = dict(box=pct_box(bb,w,h),
                         origin=[round((pv[0]-bb[0])/(bb[2]-bb[0])*100,2), round((pv[1]-bb[1])/(bb[3]-bb[1])*100,2)])
    hole = np.array(m) > 0

    # Effects: everything opaque in the box.
    fxs = []
    fxmask = np.zeros((h,w), bool)
    labels, _ = ndimage.label(a[:,:,3] > 8, structure=np.ones((3,3)))
    objs = ndimage.find_objects(labels)
    for i,(kind, box) in enumerate(spec["fx"]):
        x0,y0 = px(box[:2],w,h); x1,y1 = px(box[2:],w,h)
        x0,y0,x1,y1 = int(x0),int(y0),int(min(w,x1+1)),int(min(h,y1+1))
        # Whole shapes whose box lies inside the box, so nothing of the body comes with them
        sub = np.zeros((h,w),bool)
        for k, sl in enumerate(objs, start=1):
            if sl[0].start >= y0-1 and sl[0].stop <= y1+1 and sl[1].start >= x0-1 and sl[1].stop <= x1+1:
                sub |= labels == k
        # Skip specks: a layer of a stray pixel or two isn't worth its own layer (or request).
        if sub.sum() < MIN_FX_PIXELS:
            print("speck, skipped:", pose, kind, box); continue
        lay = a.copy(); lay[~sub] = 0
        L = Image.fromarray(lay); bb2 = L.getbbox()
        if not bb2: print("empty fx", pose, kind, box); continue
        save(L.crop(bb2), OUT / f"pup-{pose}-fx{len(fxs)}.webp")
        fxs.append(dict(kind=kind, box=pct_box(bb2,w,h)))
        fxmask |= sub
    entry["fx"] = fxs

    # Eyelids: cover the eye in the face colour around it, with a closed-eye line.
    lids = []
    rgb = a[:,:,:3].astype(int); lum = rgb.mean(axis=2)
    for j,(cx,cy,r) in enumerate(spec["eyes"]):
        cxp, cyp = cx*w/100, cy*h/100; rp = r*w/100
        yy, xx = np.mgrid[0:h,0:w]
        near = (xx-cxp)**2 + (yy-cyp)**2 <= rp**2
        darkall = (lum < 90) & (a[:,:,3] > 200)
        # The whole eye: the dark shape that has the most pixels near the given point
        lab, _ = ndimage.label(darkall)
        ids, counts = np.unique(lab[near & darkall], return_counts=True)
        eye = lab == ids[np.argmax(counts)]
        # Its white highlight sits inside it: fill holes so the box is the whole eye
        eye = ndimage.binary_fill_holes(eye)
        ys, xs = np.nonzero(eye)
        dark = eye & darkall
        x0,x1,y0,y1 = xs.min(), xs.max(), ys.min(), ys.max()
        pad = 4
        X0,Y0,X1,Y1 = x0-pad, y0-pad, x1+pad+1, y1+pad+1
        ring = np.zeros((h,w),bool); ring[Y0-5:Y1+5, X0-5:X1+5] = True; ring[Y0:Y1, X0:X1] = False
        face = ring & (lum > 170) & (a[:,:,3] > 200)
        col = tuple(int(v) for v in np.median(rgb[face],axis=0))
        outline = tuple(int(v) for v in np.median(rgb[dark],axis=0))
        bw, bh = X1-X0, Y1-Y0
        # Paint opaque face colour, then feather only the alpha, so no dark fringe shows
        S = 4
        big = Image.new("RGB",(bw*S,bh*S),col); d = ImageDraw.Draw(big)
        ew, eh = (x1-x0+1)*S, (y1-y0+1)*S
        lw = max(2*S, round(min(ew,eh)*0.16))
        d.arc((pad*S - ew*0.05, pad*S - eh*0.25, pad*S + ew*1.05, pad*S + eh*0.85), 20, 160, fill=outline, width=lw)
        rgbL = big.resize((bw,bh), Image.LANCZOS)
        alpha = Image.new("L",(bw,bh),0)
        ImageDraw.Draw(alpha).rounded_rectangle((1,1,bw-2,bh-2), radius=min(bw,bh)//2, fill=255)
        alpha = alpha.filter(ImageFilter.GaussianBlur(1.2))
        lid = rgbL.convert("RGBA"); lid.putalpha(alpha)
        save(lid, OUT / f"pup-{pose}-lid{j}.webp")
        lids.append(dict(box=pct_box((X0,Y0,X1,Y1),w,h)))
    entry["lids"] = lids

    # The body: what's left
    b = a.copy()
    b[hole | fxmask] = 0
    B = Image.fromarray(b)
    save(B, OUT / f"pup-{pose}-body.webp")

    # Debug: body tinted, tail red, fx blue, lids green; and a reassembly check
    dbg = Image.new("RGBA",(w*2,h),(255,255,255,255))
    dbg.alpha_composite(B)
    tl = Image.new("RGBA",(w,h),(255,0,0,0)); tl.paste(Image.new("RGBA",(w,h),(255,0,0,150)),(0,0),Image.fromarray((hole*255).astype('uint8')))
    dbg.alpha_composite(tl)
    fl = Image.new("RGBA",(w,h),(0,0,0,0)); fl.paste(Image.new("RGBA",(w,h),(0,80,255,150)),(0,0),Image.fromarray((fxmask*255).astype('uint8')))
    dbg.alpha_composite(fl)
    d = ImageDraw.Draw(dbg)
    d.ellipse((pv[0]-4,pv[1]-4,pv[0]+4,pv[1]+4), fill=(0,160,0,255))
    for L in lids:
        x,y,ww,hh = L["box"]; d.rectangle((x*w/100,y*h/100,(x+ww)*w/100,(y+hh)*h/100), outline=(0,180,0,255), width=2)
    # Reassembled with lids shown
    re = Image.new("RGBA",(w,h),(255,255,255,255))
    re.alpha_composite(tail); re.alpha_composite(B)
    for i,f in enumerate(fxs):
        L = Image.open(OUT / f"pup-{pose}-fx{i}.webp"); x,y,_,_ = f["box"]; re.alpha_composite(L,(round(x*w/100),round(y*h/100)))
    for j,L in enumerate(lids):
        li = Image.open(OUT / f"pup-{pose}-lid{j}.webp"); x,y,_,_ = L["box"]; re.alpha_composite(li,(round(x*w/100),round(y*h/100)))
    dbg.alpha_composite(re,(w,0))
    dbg.save(DBG / f"{pose}.png")
    manifest[pose] = entry

(OUT/"rig.json").write_text(json.dumps(manifest, indent=1))
print("ok")

def ts_rig(manifest):
    def arr(a): return "[" + ", ".join(str(x) for x in a) + "]"
    lines = [
        "// Generated by scripts/rig-pup.py from the poses in public/brand/mascot. Re-run it if the art changes.",
        'import type { PupPose } from "./pup";', "",
        "/** How a layer moves. */",
        'export type PupFx = "flicker" | "twinkle" | "wiggle" | "spin" | "pop" | "float" | "streak" | "zzz" | "bob" | "pulse";', "",
        "/** Each pose cut into layers. Boxes are [left, top, width, height] in % of the pose. */",
        "export interface PupRig {",
        "  size: [number, number];",
        "  /** How the whole pup moves */",
        '  motion: "idle" | "perk" | "work" | "tilt" | "sigh" | "float" | "gallop" | "snooze" | "hop" | "ponder";',
        "  /** How the tail wags */",
        '  wag: "slow" | "fast" | "droop" | "sleepy" | "none";',
        "  /** The tail, and the point on it (in % of its own box) that it swings from */",
        "  tail: { box: [number, number, number, number]; origin: [number, number] };",
        "  fx: { kind: PupFx; box: [number, number, number, number] }[];",
        "  /** Eyelids, shown for a moment to blink */",
        "  lids: { box: [number, number, number, number] }[];",
        "}", "",
        "export const PUP_RIG: Record<PupPose, PupRig> = {",
    ]
    for pose, e in manifest.items():
        fx = ", ".join('{ kind: "%s", box: %s }' % (f["kind"], arr(f["box"])) for f in e["fx"])
        lids = ", ".join("{ box: %s }" % arr(l["box"]) for l in e["lids"])
        lines.append(f'  {pose}: {{ size: {arr(e["size"])}, motion: "{e["motion"]}", wag: "{e["wag"]}", tail: {{ box: {arr(e["tail"]["box"])}, origin: {arr(e["tail"]["origin"])} }}, fx: [{fx}], lids: [{lids}] }},')
    lines.append("};")
    return "\n".join(lines) + "\n"

if TS:
    TS.write_text(ts_rig(manifest))
