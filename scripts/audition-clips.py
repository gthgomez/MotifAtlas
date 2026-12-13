"""Prepare private blind auditions. Never modify an input recording."""
import argparse
from hashlib import sha256
from pathlib import Path
import random
import json
import numpy as np
import pyloudnorm as pyln
from scipy.signal import resample_poly
import soundfile as sf


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path, x, rate):
    sf.write(path, np.clip(x, -.999, .999), rate, subtype="PCM_16")
    return sha256(path.read_bytes()).hexdigest()


def linked_pair(x, y, rate):
    meter=pyln.Meter(rate)
    a,b=meter.integrated_loudness(x),meter.integrated_loudness(y)
    if not np.isfinite([a,b]).all():
        raise ValueError("Cannot match silent material.")
    target=min(-18,a+20*np.log10(.85/np.max(np.abs(x))),b+20*np.log10(.85/np.max(np.abs(y))))
    return x*10**((target-a)/20),y*10**((target-b)/20),float(target)


def read_audio(path,seconds=None):
    rate=sf.info(path).samplerate
    x,s=sf.read(path,frames=int(rate*seconds) if seconds else -1,always_2d=True,dtype="float32")
    if s!=44100:
        x=resample_poly(x,44100,s,axis=0)
    return x


def reduced(clip):
    mono=resample_poly(clip.mean(axis=1),160,441)
    # Fixed gain over the clip, purely to keep the short listening copy audible.
    return mono*.75/max(.01,float(np.max(np.abs(mono))))


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("showcase",type=Path)
    ap.add_argument("baseline",type=Path,nargs="?",help="Optional folder with original town and boss renders for comparison.")
    ap.add_argument("output",type=Path)
    args=ap.parse_args()
    out=args.output
    out.mkdir(parents=True,exist_ok=False)
    clips=out/"snippets"
    clips.mkdir()
    audio=out/"audio"
    audio.mkdir()
    rng=random.Random(642571)
    rate=44100
    music=sorted((args.showcase/"Music").glob("*.wav"))
    effects=sorted((args.showcase/"Effects").glob("*.wav"))
    if (len(music),len(effects))!=(13,26):
        raise ValueError("Incomplete showcase")
    key={}
    for i,path in enumerate(music,1):
        x=read_audio(path)
        loop=read(path.with_suffix(".recipe.json"))["edit"]["loop"]
        starting=int(rate*min(4.5,.12*len(x)/rate))
        save(clips/f"music{i:02}.wav",reduced(x[starting:starting+rate*8]),16000)
        excerpt=np.concatenate([x[-rate*3:],x[:rate*3]]) if loop else x[-rate*9:]
        save(clips/f"ending{i:02}.wav",reduced(excerpt),16000)
    trials=[]
    order=list(range(13))
    rng.shuffle(order)
    for i,j in enumerate(order,1):
        x=read_audio(music[j],8)
        name=f"m{i:02}.wav"
        key[name]={"source":music[j].name,"sha256":save(clips/name,reduced(x),16000)}
        loop=read(music[j].with_suffix(".recipe.json"))["edit"]["loop"]
        trials.append(dict(file=name,name=music[j].stem,kind="Loop" if loop else "Ending cue"))
        (audio/name).write_bytes(music[j].read_bytes())
    order=list(range(26))
    rng.shuffle(order)
    for i,j in enumerate(order,1):
        x=read_audio(effects[j],4)
        if len(x)<rate*.9:
            x=np.concatenate([x,np.zeros((int(rate*.27),x.shape[1])),x])
        name=f"e{i:02}.wav"
        key[name]={"source":effects[j].name,"sha256":save(clips/name,reduced(x),16000)}
        trials.append(dict(file=name,name=effects[j].stem,kind="Effect"))
        (audio/name).write_bytes(effects[j].read_bytes())
    for name,indices in {"movement":[5,6,7,8],"world":[24,25,26],"combat":[9,10,11,12],"magic":[13,14,15,16,17],
                         "ambience":[20,21],"creatures":[18,19],"ui":[1,2,3,4],"rewards":[22,23]}.items():
        sequence=[]
        for i in indices:
            x=read_audio(effects[i-1],3)
            # The group has one common gain so event dynamics remain comparable.
            sequence.extend([x,np.zeros((int(rate*.33),2))])
        save(clips/(name+".wav"),reduced(np.concatenate(sequence)),16000)
    pairs=[]
    # Each comparison uses original project assets only. Historical renders
    # include a release tail. Compare equal-duration excerpts without a tail.
    for n,(left,right,scene) in enumerate([
        (args.baseline/"directions"/"lantern-borough-9137.wav" if args.baseline else music[10],music[1],"Town"),
        (args.baseline/"battle"/"obsidian-tribunal-9137-before.wav" if args.baseline else music[12],music[5],"Boss"),
        (music[4],music[11],"Combat"),(music[2],music[9],"Quiet exploration"),
        (music[0],music[10],"Town entrance")],1):
        x,y=read_audio(left,20),read_audio(right,20)
        length=min(len(x),len(y))
        x,y,target=linked_pair(x[:length],y[:length],rate)
        entries=[]
        for path,wav in [(left,x),(right,y)]:
            file=f"pair-{n}-{len(entries)+1}.wav"
            digest=save(audio/file,wav,rate)
            save(clips/file,resample_poly(wav[:8*rate].mean(axis=1),160,441),16000)
            entries.append({"file":file,"name":path.stem,"sha256":digest})
        pairs.append({"context":scene,"tracks":entries,"matchedLUFS":target,"seconds":length/rate})
    (out/"answer-key.json").write_text(json.dumps(key,indent=2),encoding="utf-8")
    (out/"pairs.json").write_text(json.dumps(pairs,indent=2),encoding="utf-8")
    template=Path(__file__).with_name("listening.html").read_text(encoding="utf-8")
    (out/"Listen.html").write_text(template.replace("/* PAIRS */[]",json.dumps(pairs)).replace("/* TRIALS */[]",json.dumps(trials).replace("<",r"\u003c")),encoding="utf-8")
    print(len(key),"blind clips,",len(pairs),"matched pairs")

if __name__=="__main__":
    main()
