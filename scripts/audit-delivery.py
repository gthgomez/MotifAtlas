"""Independent decode of downloaded material. Use the pinned QA environment."""
from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import itertools
import json
from math import log10
from pathlib import Path
import struct

import mido
import numpy as np
import pyloudnorm as pyln
from scipy import signal
import soundfile as sf


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(ok, why):
    if not ok:
        raise ValueError(why)


def db(peak):
    return float(20 * log10(max(1e-10, float(peak))))


def power(x):
    return float(np.sqrt(np.mean(np.square(x), dtype=np.float64)))


def stats(x, rate):
    duration = len(x) / rate
    require(np.isfinite(x).all() and 0.001 < duration <= 610, "invalid PCM")
    peak = float(np.max(np.abs(x)))
    seam = float(np.max(np.abs(x[-1] - x[0])))
    slope = float(np.max(np.abs((x[1]-x[0]) - (x[-1]-x[-2]))))
    # The reference is the interior signal of this recording, without the seam.
    delta = np.diff(x, axis=0)
    d99 = float(np.percentile(np.abs(delta), 99))
    d299 = float(np.percentile(np.abs(np.diff(delta, axis=0)), 99))
    # Modest blocks keep the reference meter independent and memory bounded.
    step = max(1, rate // 20)
    blocks = len(x) // step
    energy = np.sqrt(np.mean((x[:blocks*step].reshape(blocks, step, x.shape[1]))**2, axis=(1,2))) if blocks else np.array([power(x)])
    attack = np.where(np.max(np.abs(x), axis=1) >= max(0.0001, peak*.05))[0]
    # Use a Hann-windowed Welch spectrum. Share is based on channel power,
    # preserving out-of-phase content.
    f, density = signal.welch(x, rate, nperseg=min(2048,len(x)), axis=0)
    density = density.mean(axis=1)
    distribution = density / max(float(density.sum()), 1e-20)
    def band(lo, hi):
        return float(distribution[(f>=lo)&(f<hi)].sum())
    # ITU-R BS.1770-5 § Annex 1 requires complete 400 ms blocks with a
    # 100 ms hop. pyloudnorm rounds the *count* of blocks for fractions.
    # Keep its result on the full input as a separate sensitivity check.
    def integrated(y):
        v=pyln.Meter(rate).integrated_loudness(y) if len(y)>=round(.4*rate) and peak>0 else None
        return float(v) if v is not None and np.isfinite(v) else None
    hop=round(.1*rate)
    full=integrated(x)
    loudness=integrated(x[:len(x)//hop*hop]) if len(x)%hop else full
    # Independently interpolate four times, including context on each side of
    # an internal block. This is a screening estimate of intersample peaks.
    top = peak
    for start in range(0,len(x),rate*3):
        chunk=x[max(start-35,0):start+rate*3+35]
        top=max(top,float(np.max(np.abs(signal.resample_poly(chunk,4,1,axis=0)))))
    return dict(seconds=duration, frames=len(x), rate=rate, channels=x.shape[1],
                peak_dbfs=db(peak), rms_dbfs=db(power(x)), peak4x_db=db(top),
                clipped=int((np.abs(x)>=.99999).sum()), dc=float(np.max(np.abs(x.mean(axis=0,dtype=np.float64)))),
                lufs=loudness, pyloudnorm_uncut=full, onset_ms=float(1000*attack[0]/rate) if len(attack) else None,
                centroid_hz=float(np.sum(f*distribution)), low_share=band(0,250), high_share=band(4000,rate/2+1),
                quiet_pct=float((energy<.0001).mean()*100), block_span_db=db(np.percentile(energy,90))-db(np.percentile(energy,10)),
                seam=seam, slope_gap=slope, interior_step99=d99, interior_curvature99=d299,
                seam_ratio=seam/max(d99,1e-8), slope_ratio=slope/max(d299,1e-8))


def wav_loop(path):
    with path.open("rb") as f:
        require(f.read(4)==b"RIFF","RIFF")
        require(struct.unpack("<I",f.read(4))[0]+8==path.stat().st_size,"file length")
        require(f.read(4)==b"WAVE","WAVE")
        while header:=f.read(8):
            tag,size=struct.unpack("<4sI",header)
            if tag==b"smpl":
                meta=f.read(size)
                require(size==60 and struct.unpack_from("<I",meta,28)[0]==1,"smpl")
                frames=struct.unpack_from("<II",meta,44)
                return dict(start=frames[0], endExclusive=frames[1]+1)
            f.seek(size+(size%2),1)
    return None


def midi_check(path,score):
    mid=mido.MidiFile(path)
    require(mid.type==1 and mid.ticks_per_beat==score["ppq"]==480 and len(mid.tracks)==len(score["tracks"])+1, "MIDI header")
    markers={}
    position=0
    signature=None
    for e in mid.tracks[0]:
        position+=e.time
        if e.type=="marker":
            markers[e.text]=position
        if e.type=="key_signature":
            signature=e.key
        if e.type=="set_tempo":
            tempo=e.tempo
        if e.type=="time_signature":
            meter=[e.numerator,e.denominator]
    r=score["meta"]["resolved"]
    require(abs(tempo-60_000_000/r["tempo"])<=.51 and meter==[r["timeSignature"]["beats"],4], "MIDI tempo and meter")
    require(markers.get("loop_start")==score["loop"]["startTick"] and markers.get("loop_end")==score["loop"]["endTick"],"loop marker")
    modes={"minor","aeolian","melodicMinor","harmonicMinor","pentatonicMinor","blues"}
    minor=r["key"]["mode"] in modes
    require(signature and signature.endswith("m")==minor,"wrong MIDI key mode")
    # Independently decode the General MIDI hint and the mixer on each lane.
    programs={
        "wood-flute":73,"felt-harp":46,"march-horns":61,"viola-section":48,
        "low-brass":57,"cello-motor":42,"battle-brass":61,"battle-strings":48,
        "concert-brass":61,"bowed-ostinato":48,"picked-bass":34,"festival-reed":71,
        "brass-lead":61,"french-horn":60,"pulse-lead":80,"triangle-lead":82,
        "piano":0,"electric-piano":4,"music-box":10,"pluck-bass":34,
        "string-pad":48,"analog-pad":89,"timpani":47,
    }
    drums={36,38,39,42,46,45,47,48,49,51,70,53}
    seen=set()
    routes=[]
    count=0
    for track,part in zip(mid.tracks[1:],score["tracks"]):
        patch=part["instrumentId"]
        kit=patch in {"perc-kit","battle-kit","hall-kit"}
        lanes={m.channel for m in track if hasattr(m,"channel")}
        require(len(lanes)==1,"mixed MIDI channels in one track")
        channel=next(iter(lanes))
        port=next((m.port for m in track if m.type=="midi_port"),0)
        require((port,channel) not in seen and (channel==9)==kit,"channel or port collision")
        seen.add((port,channel))
        hints=[m.program for m in track if m.type=="program_change"]
        require(hints==([] if kit else [programs[patch]]),"program for "+patch)
        cc={m.control:m.value for m in track if m.type=="control_change"}
        require(cc[7]==int(127*part["volume"]+.5) and cc[10]==int(63.5*(1+part["pan"])+.5),"mixer")
        routes.append(dict(patch=patch,port=port,channel=channel,program=hints,controls=cc))
        expected=Counter()
        for n in part["events"]:
            pitch=n["pitch"]
            if kit and pitch not in drums:
                pitch=76
            expected[n["start"],pitch,n["velocity"]]+=1
            expected[n["start"]+n["duration"],pitch,0]+=1
            count+=1
        actual=Counter()
        pos=0
        for e in track:
            pos+=e.time
            if e.type in ("note_on","note_off"):
                actual[pos,e.note,0 if e.type=="note_off" else e.velocity]+=1
                require(e.channel==channel,"channel")
        require(expected==actual, "MIDI gates differ from "+part["name"])
    return dict(notes=count,tracks=len(mid.tracks)-1,tempo_bpm=60_000_000/tempo,markers=markers,key=signature,routes=routes)


def verify_receipt(folder,filename):
    book=read(folder/filename)
    require(len({f["path"] for f in book["files"]})==len(book["files"]),"duplicate receipt path")
    for item in book["files"]:
        path=(folder/item["path"]).resolve()
        require(path.is_relative_to(folder.resolve()),"invalid receipt path")
        require(path.stat().st_size==item["bytes"] and sha256(path.read_bytes()).hexdigest()==item["sha256"],"receipt mismatch "+str(path))
    return book


def audit_collection(root, group, report):
    folder=root/group
    book=verify_receipt(folder,"atlas-library.json")
    if group=="Reliquary":
        adapter=verify_receipt(folder,"atlas-effects.json")
        export_map=[{k:a[k] for k in ["event","loop","path"]} for a in book["assets"]]
        audio_files=[f for f in book["files"] if f["path"].startswith("audio/")]
        require(adapter==dict(format=book["format"],version=1,consumer={"profile":"reliquary"},
                              target="wav",assets=export_map,files=audio_files),"adapter mapping or private field")
    for a in book["assets"]:
        path=folder/a["path"]
        info=sf.info(path)
        x,rate=sf.read(path,dtype="float32",always_2d=True)
        item=stats(x,rate)
        item.update(group=group,file=a["path"],name=a["name"],loop=a["loop"] is not None,codec=info.subtype)
        require(a["rights"]["status"]=="generated","unexpected rights")
        if info.format=='WAV':
            require(info.subtype=="PCM_16" and wav_loop(path)==a["loop"],"bad WAV or smpl loop")
        else:
            require(info.format=='OGG' and info.subtype=='VORBIS',"invalid Ogg")
        raw=a["preEncode"]
        require(len(x)==raw["frames"] and rate==raw["sampleRate"] and x.shape[1]==raw["channels"],"decoded format differs: "+a["path"])
        require((item["lufs"] is None)==(raw["lufs"] is None), "loudness eligibility disagreement")
        if item["lufs"] is not None:
            item["lufs_delta"]=item["lufs"]-raw["lufs"]
            item["uncut_delta"]=item["pyloudnorm_uncut"]-raw["lufs"] if item["pyloudnorm_uncut"] is not None else None
        if group=='Music':
            score=read(path.with_suffix(".motif.json"))["composition"]
            item["midi"]=midi_check(path.with_suffix(".mid"),score)
            if a["loop"]:
                expected=(score["loop"]["endTick"]-score["loop"]["startTick"])*rate*60/(480*score["meta"]["resolved"]["tempo"])
                require(abs(expected-len(x))<=.51,"beat alignment")
            lead=next(t for t in score["tracks"] if t["role"]=="lead")
            pitches=[n["pitch"] for n in lead["events"]]
            item.update(mean_pitch=float(np.mean(pitches)),span=max(pitches)-min(pitches),
                        section_form=[s["kind"] for s in score["sections"]])
        reasons=[]
        if item["peak_dbfs"]<-56 or item["rms_dbfs"]<-62:reasons.append("near silent")
        if item["clipped"] or item["peak4x_db"]>0:reasons.append("overload")
        if item["dc"]>.02:reasons.append("DC")
        if item["loop"] and max(item["seam_ratio"],item["slope_ratio"])>2:reasons.append("seam")
        if abs(item.get("lufs_delta",0))>.5:reasons.append("meter disagreement")
        item["flags"]=reasons
        report["assets"].append(item)
        print(group,a["path"],round(item["seconds"],3),"s",round(item["peak_dbfs"],1),"dBFS",
              round(item["lufs"],2) if item["lufs"] is not None else "-","LUFS",','.join(reasons),flush=True)


def audit_pack(folder):
    book=verify_receipt(folder,"atlas-pack.json")
    public=verify_receipt(folder,"atlas-runtime.json")
    keys={"format","version","bpm","beatsPerBar","sampleRate","frames","loop","gains"}
    client=read(folder/"roblox"/"AtlasPack.json")
    require(client=={k:book[k] for k in keys},"unexpected or private Roblox fields")
    streams=[f for f in book["files"] if f["path"] in {"bed.wav","theme.wav","drive.wav","event.wav"}]
    require(public==dict(client,title=book["title"],files=streams),"public timing or provenance leak")
    grid=public["frames"]*public["bpm"]/(60*public["sampleRate"]*public["beatsPerBar"])
    require(abs(grid-round(grid))*60*public["sampleRate"]*public["beatsPerBar"]/public["bpm"]<.501,"adaptive beat alignment")
    data={}
    for label in ["bed","theme","drive","mix"]:
        path=folder/(label+".wav")
        x,rate=sf.read(path,dtype="float32",always_2d=True)
        require(wav_loop(path)==book["loop"] and x.shape==(book["frames"],2) and rate==book["sampleRate"],"stem timing")
        data[label]=x
    error=float(np.max(np.abs(data["bed"]+data["theme"]+data["drive"]-data["mix"])))
    require(error<=4/32768,"non-additive stems")
    blends={}
    for name,gains in book["gains"].items():
        mix=sum(data[s]*g for s,g in gains.items())
        blends[name]=stats(mix,rate)
        require(blends[name]["clipped"]==0 and blends[name]["rms_dbfs"]>-60, "bad blend")
    return dict(max_sum_error=error,frames=book["frames"],blends=blends,bars=round(grid),
                pickup=stats(*sf.read(folder/"event.wav",dtype="float32",always_2d=True)))


def study(data):
    by_name={}
    collisions=[]
    segments={}
    for item in data["all"]:
        shape=tuple(np.diff(item["pitches"]).tolist())
        steps=tuple(np.diff(item["starts"]).tolist())
        by_name.setdefault(item["cue"],set()).add((shape,steps))
        for idx in range(len(shape)-11):
            key=shape[idx:idx+12],steps[idx:idx+12]
            if len(set(key[0]))<3:continue
            prior=segments.get(key)
            if prior and prior[0]!=item["cue"]:
                collisions.append([prior,[item["cue"],item["seed"],idx]])
            else:segments[key]=[item["cue"],item["seed"],idx]
    families={}
    for sample in data["family"]:
        row=families.setdefault(sample["preset"],{"hashes":set(),"different":[]})
        row["hashes"].add(sample["pcm16Sha256"])
        if sample["seed"]==51:
            require(sample["residual"]<1e-6,"identity control")
        else:
            row["different"].append(sample["residual"])
    require(len(families)==26 and all(len(f["hashes"])==4 and min(f["different"])>1e-5 for f in families.values()),
            "unchanged or gain-only variation")
    return dict(variation_by_preset={k:dict(unique_wav=len(f["hashes"]),min_residual=min(f["different"])) for k,f in families.items()},
                cue_counts={k:len(s) for k,s in by_name.items()},scores=len(data["all"]),effect_count=len(data["family"]),
                cross_cue_12_interval_rhythm_matches=collisions,
                family_silent_or_clipped=[(s["preset"],s["seed"]) for s in data["family"] if s["clipped"] or s["peak"]<.001])


def main():
    p=ArgumentParser()
    p.add_argument("directory",type=Path)
    opts=p.parse_args()
    root=opts.directory
    report={"assets":[]}
    for group in ["Music","Effects","ManaNet","Reliquary"]:
        audit_collection(root,group,report)
    report["adaptive"]=audit_pack(root/"Adaptive")
    report["study"]=study(read(root/"Study.json"))
    rate=44100
    sine=np.sin(np.arange(rate)*2*np.pi*440/rate)[:,None]*.4
    clean=stats(sine,rate)
    broken=stats(np.vstack([sine[:-1],[[.91]]]),rate)
    require(broken["seam_ratio"]>10 and clean["seam_ratio"]<1.5, "seam negative control")
    report["controls"]={"clean_seam_ratio":clean["seam_ratio"],"broken_seam_ratio":broken["seam_ratio"]}
    (root/"measurements-complete-blocks.json").write_text(json.dumps(report,indent=2,allow_nan=False),encoding="utf-8")
    flags=[(a["file"],a["flags"]) for a in report["assets"] if a["flags"]]
    print("Review",flags)
    require(not flags,"Review the flagged deliveries before accepting the collection.")
    require(not report["study"]["family_silent_or_clipped"],"effect variation fault")
    require(min(report["study"]["cue_counts"].values())==8,"symbolic duplicate")


if __name__=="__main__":
    main()
