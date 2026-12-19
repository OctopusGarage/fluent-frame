"""Regenerate the offline subset with Python 3.11 and cmudict==1.1.3."""
import gzip
from pathlib import Path
import re
import cmudict

phones = dict(zip(
    "AA AE AH AO AW AY B CH D DH EH ER EY F G HH IH IY JH K L M N NG OW OY P R S SH T TH UH UW V W Y Z ZH".split(),
    "ɑ æ ʌ ɔ aʊ aɪ b tʃ d ð ɛ ɝ eɪ f g h ɪ i dʒ k l m n ŋ oʊ ɔɪ p r s ʃ t θ ʊ u v w j z ʒ".split(), strict=True))
onsets = set("bl br dr dw fl fr gl gr kl kr kw pl pr sk sl sm sn sp st sw tr tw θr ʃr skr spl spr str skw".split())


def transcribe(seq):
    parts = []
    previous = -1
    primary = None
    vowels = 0
    for code in seq:
        sound = phones[code.rstrip("012")]
        if code[-1].isdigit():
            vowels += 1
            if code.endswith("1"):
                if primary is not None:
                    return None
                primary = len(parts)
                while primary > previous + 1:
                    cluster = "".join(parts[primary-1:])
                    if primary < len(parts) and cluster not in onsets:
                        break
                    if cluster == "ŋ":
                        break
                    primary -= 1
            previous = len(parts)
            sound = {"AH0": "ə", "ER0": "ɚ"}.get(code, sound)
        parts.append(sound)
    if primary is None:
        return None
    if vowels > 1:
        parts.insert(primary, "ˈ")
    return "".join(parts)


if __name__ == "__main__":
    lines = []
    for word, variants in sorted(cmudict.dict().items()):
        if len(variants) != 1 or not re.fullmatch("[a-z]{3,32}", word):
            continue
        ipa = transcribe(variants[0])
        if ipa:
            lines.append(f"{word} {ipa}\n")
    out = Path(__file__).resolve().parents[1] / "apps/extension/dictionary/us.gz"
    out.write_bytes(gzip.compress("".join(lines).encode(), mtime=0))
    print(len(lines), out.stat().st_size)
