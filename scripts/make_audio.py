"""Make recorded audio (Azure neural voice) for every word and example sentence in the app pack.
Writes app/public/audio/<hash>.mp3 and app/public/audio/index.json (text -> file). The app plays these
and falls back to the phone's voice for any text without a file. Runs again safely: only new or changed
texts are sent, files no longer used are deleted.

Key: environment AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, or a file .azure_key in the project root
(not in git) with lines KEY=... and REGION=... . Optional: AZURE_VOICE (default nl-NL-FennaNeural).
Usage: python -I scripts/make_audio.py [--dry-run]
Testing: AZURE_TTS_URL replaces the Azure address, AUDIO_DIR the output folder."""
import re, hashlib, json, os, pathlib, sys, time, urllib.error, urllib.request
from xml.sax.saxutils import escape

root = pathlib.Path(__file__).resolve().parent.parent
pack = json.load(open(root/'app/src/data/a1.json', encoding='utf-8'))
out = pathlib.Path(os.environ.get('AUDIO_DIR') or root/'app/public/audio')
dry = '--dry-run' in sys.argv

cfg = {}
kf = root/'.azure_key'
if kf.exists():
    for line in open(kf, encoding='utf-8'):
        if '=' in line:
            k, v = line.split('=', 1); cfg[k.strip().upper()] = v.strip()
KEY = os.environ.get('AZURE_SPEECH_KEY') or cfg.get('KEY', '')
REGION = os.environ.get('AZURE_SPEECH_REGION') or cfg.get('REGION', 'westeurope')
VOICE = os.environ.get('AZURE_VOICE') or cfg.get('VOICE', 'nl-NL-FennaNeural')
URL = os.environ.get('AZURE_TTS_URL') or f'https://{REGION}.tts.speech.microsoft.com/cognitiveservices/v1'
PER_MIN = int(os.environ.get('AZURE_PER_MIN') or cfg.get('PER_MIN', 18))  # free tier allows 20 requests a minute

def clean(t):  # the same text the app passes to speak(): see speech.ts clean()
    return ' '.join(t.replace('...', ' ').split()).strip()

texts = []
for e in pack:
    texts.append(clean(f"{e['article']} {e['word']}" if e['article'] else e['word']))
    if e['exNl']: texts.append(clean(e['exNl']))
reading = json.load(open(root/'app/src/data/texts.json', encoding='utf-8'))   # the Read tab
for t in reading['texts']:
    texts += [clean(x['nl']) for x in t['s']]
for g in reading['gloss'].values():
    texts.append(clean(f"{g['article']} {g['word']}" if g['article'] else g['word']))
texts += [clean(e['word']) for e in pack if e['article']]   # Speak tab: nouns said on their own too
sounds_ts = (root/'app/src/sounds.ts').read_text(encoding='utf-8')     # Speak tab: the word pairs
for a_, b_ in re.findall(r"\['([^']+)', '[^']*', '([^']+)', '[^']*'\]", sounds_ts): texts += [a_, b_]
for t in reading['texts']:   # every word of the reading texts, tapped alone in the practice sheet (lowercase: speech.ts falls back to it)
    for x in t['s']:
        for w in x['nl'].split():
            w = re.sub(r'^[^\w]+|[^\w]+$', '', w)
            if w: texts.append(w.lower())
texts = sorted(set(t for t in texts if t))

fname = lambda t: hashlib.sha1(f'{VOICE}|{t}'.encode()).hexdigest()[:16] + '.mp3'
out.mkdir(parents=True, exist_ok=True)
idx_path = out/'index.json'
todo = [t for t in texts if not (out/fname(t)).exists()]
chars = sum(len(t) for t in todo)
print(f'{len(texts)} texts, {len(todo)} to make ({chars} characters, voice {VOICE})')
if dry:
    print(f'about {len(todo) / PER_MIN:.0f} min at {PER_MIN} a minute; free tier is 500,000 characters a month')
    sys.exit(0)
if todo and not KEY:
    sys.exit('No key: set AZURE_SPEECH_KEY or write KEY=... in .azure_key')

def synth(t):
    ssml = (f"<speak version='1.0' xml:lang='nl-NL'><voice name='{VOICE}'>{escape(t)}</voice></speak>").encode()
    req = urllib.request.Request(URL, data=ssml, method='POST', headers={
        'Ocp-Apim-Subscription-Key': KEY, 'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'language-learning-audio'})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 502, 503) and attempt < 5:
                time.sleep(int(err.headers.get('Retry-After') or 0) or 5 * (attempt + 1)); continue
            sys.exit(f'Azure said {err.code} for "{t}": {err.read()[:300]!r}')

made = 0
for i, t in enumerate(todo):
    t0 = time.time()
    data = synth(t)
    if not data or len(data) < 200:
        sys.exit(f'empty audio for "{t}"')
    (out/fname(t)).write_bytes(data); made += 1
    if (i + 1) % 25 == 0: print(f'  {i + 1}/{len(todo)}')
    if i + 1 < len(todo): time.sleep(max(0, 60 / PER_MIN - (time.time() - t0)))

index = {t: fname(t) for t in texts}
json.dump(index, open(idx_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True)
gone = [p for p in out.glob('*.mp3') if p.name not in set(index.values())]
for p in gone: p.unlink()
print(f'made {made}, removed {len(gone)} unused, index has {len(index)} -> {idx_path}')
