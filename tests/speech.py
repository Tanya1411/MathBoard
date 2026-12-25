"""A made-up voice for the microphone tests: syllables with a moving pitch and the resonances of vowels."""
import array
import math
import random
import wave

RATE = 48000
VOWELS = [(730, 1090, 2440), (270, 2290, 3010), (300, 870, 2240), (530, 1840, 2480), (570, 840, 2410)]


def write_speech(path, seconds=10, noise=0):
    rnd = random.Random(3)
    out = [0.0] * (RATE * seconds)
    at = RATE // 5
    while at < len(out) - RATE // 2:
        for _ in range(rnd.randint(3, 6)):
            length, pitch, vowel = int(RATE * rnd.uniform(0.13, 0.24)), rnd.uniform(105, 150), rnd.choice(VOWELS)
            phase, state = 0.0, [[0.0, 0.0] for _ in vowel]
            for i in range(min(length, len(out) - at)):
                part = i / length
                phase += pitch * (1.1 - 0.2 * part) / RATE
                pulse = 1.0 if phase >= 1 else 0.0
                phase %= 1
                value = 0.0
                for n, (f, s) in enumerate(zip(vowel, state)):
                    r = math.exp(-math.pi * (70 + 40 * n) / RATE)
                    y = pulse + 2 * r * math.cos(2 * math.pi * f / RATE) * s[0] - r * r * s[1]
                    s[1], s[0] = s[0], y
                    value += y * (f / RATE) / (n + 1)
                out[at + i] += value * math.sin(math.pi * part) ** 0.5
            at += length + int(RATE * rnd.uniform(0.01, 0.05))
        at += int(RATE * rnd.uniform(0.3, 0.6))
    top = max(map(abs, out))
    data = array.array("h", [max(-32768, min(32767, int(x / top * 9000 + rnd.gauss(0, noise)))) for x in out])
    with wave.open(str(path), "wb") as w:
        w.setparams((1, 2, RATE, 0, "NONE", ""))
        w.writeframes(data.tobytes())
