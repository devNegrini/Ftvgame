#!/usr/bin/env python3
"""
Gera os áudios do narrador com o Piper (voz neural aberta pt_BR "faber", qualidade medium).
Voz: dataset faber em domínio público (CC0), ajuste fino do modelo base hifi_tts_92 do
Piper (Hi-Fi TTS). Modelo: https://huggingface.co/rhasspy/piper-voices (pt/pt_BR/faber/medium).

  1. extrai as falas:  npx esbuild scripts/voz/frases.ts --bundle --platform=node --format=esm \
                         --outfile=/tmp/frases.mjs && node /tmp/frases.mjs > /tmp/frases.json
  2. gera os áudios:   python3 scripts/voz/gerar.py /tmp/frases.json caminho/pt_BR-faber-medium.onnx
     (precisa de `pip install piper-tts` e do ffmpeg com libopus)

Cada fala é dividida nos trechos fixos entre os espaços (nomes, duplas, arenas, números),
e cada trecho e cada valor de espaço vira um .ogg em public/voz. O manifest.json liga o
texto normalizado de cada trecho ao arquivo; o jogo junta os trechos na hora de falar.
"""
import hashlib, json, os, re, subprocess, sys, tempfile, unicodedata, wave

from piper import PiperVoice, SynthesisConfig

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'voz')
LENGTH_SCALE = 0.85  # um pouco mais rápido: ritmo de transmissão


def norm(s: str) -> str:
    """mesma normalização do jogo (narratorClips.ts): minúsculas, só letras/números"""
    s = unicodedata.normalize('NFC', s.lower())
    return re.sub(r'[^\w]+', ' ', s, flags=re.UNICODE).replace('_', ' ').strip()


def speakable(piece: str) -> str:
    """texto falado de um trecho: sem pontuação solta no começo"""
    return re.sub(r'^[\s,.;:!?]+', '', piece).strip()


def main():
    data = json.load(open(sys.argv[1], encoding='utf-8'))
    voice = PiperVoice.load(sys.argv[2])
    cfg = SynthesisConfig(length_scale=LENGTH_SCALE, noise_scale=0.6, noise_w_scale=0.75)
    pieces = {}
    for molde in data['moldes']:
        for p in molde.split('§'):
            t = speakable(p)
            if norm(t):
                pieces.setdefault(norm(t), t)
    for s in data['slots']:
        pieces.setdefault(norm(s), s)
    os.makedirs(OUT, exist_ok=True)
    manifest = {}
    with tempfile.TemporaryDirectory() as tmp:
        for i, (key, text) in enumerate(sorted(pieces.items())):
            name = hashlib.sha1(key.encode()).hexdigest()[:10] + '.ogg'
            manifest[key] = name
            dst = os.path.join(OUT, name)
            if os.path.exists(dst):
                continue
            wav = os.path.join(tmp, 'a.wav')
            with wave.open(wav, 'wb') as wf:
                voice.synthesize_wav(text, wf, syn_config=cfg)
            # mono, Opus 40 kbps, corta o silêncio do começo e do fim (as frases emendam melhor)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-af',
                            'silenceremove=start_periods=1:start_threshold=-45dB,areverse,'
                            'silenceremove=start_periods=1:start_threshold=-45dB,areverse',
                            '-c:a', 'libopus', '-b:a', '40k', '-ac', '1', dst], check=True)
            print(f'{i + 1}/{len(pieces)} {text}')
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    # apaga áudios de trechos que não existem mais
    keep = set(manifest.values()) | {'manifest.json'}
    for f in os.listdir(OUT):
        if f not in keep:
            os.remove(os.path.join(OUT, f))
    print(len(manifest), 'trechos em', os.path.abspath(OUT))


if __name__ == '__main__':
    main()
