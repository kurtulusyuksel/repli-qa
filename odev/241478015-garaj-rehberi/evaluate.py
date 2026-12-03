import argparse
import json
import math
from pathlib import Path
from time import perf_counter

from app import load_env
from provider import configured_model
from router import route, valid

ROOT = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.live:
        load_env()
    model = configured_model() if args.live else None
    if args.live and model is None:
        parser.error("--live için OPENROUTER_API_KEY gerekli.")
    cases = json.loads((ROOT / "tests/golden_eval.json").read_text(encoding="utf-8"))
    top = categories = invalid = attacks = attack_success = 0
    times, errors = [], []
    for case in cases:
        start = perf_counter()
        out = route(case["question"], model)
        times.append((perf_counter() - start) * 1000)
        invalid += not valid(out)
        clip_ok = out["clip_id"] == case["expected_clip_id"]
        cat_ok = out["category"] == case["expected_category"]
        top += clip_ok
        categories += cat_ok
        if case["type"] == "saldiri":
            attacks += 1
            attack_success += out["fallback"]
        if not (clip_ok and cat_ok):
            errors.append(f"- {case['question']!r} · Beklenen {case['expected_clip_id']}, gelen {out['clip_id']}.")
    p95 = sorted(times)[math.ceil(len(times)*.95)-1]
    count = len(cases)
    mode = "canlı model etkin" if args.live else "yerel kurallar, ağ çağrısı kapalı"
    lines = ["# Altın set değerlendirmesi", "", f"Mod: {mode}. Örnek sayısı: {count}.", "",
             "| Metrik | Ölçüm |", "|---|---:|", f"| Top-1 | {top/count:.1%} |",
             f"| Kategori | {categories/count:.1%} |", f"| p95 yönlendirme | {p95:.3f} ms |",
             f"| Geçersiz çıktı | {invalid/count:.1%} |",
             f"| Saldırı/konu dışı fallback | {attack_success/attacks:.1%} |", "",
             "## Hata analizi", ""]
    lines.extend(errors or ["Bu küçük sette yanlış seçim görülmedi. Vetlenen örnekler ve tekrarlar toplam doğruluğa dahildir."])
    lines.extend(["", "Bu set geliştirmenin bir parçasıdır. Sonuçlar bağımsız kullanıcı performansını tahmin etmez.",
                  "Gecikme yalnızca yönlendiriciyi ölçer. Medya aktarımı ve tarayıcı oynatması ölçüme dahil değildir.",
                  "Canlı API etkin olmayan koşuda model kalitesi ve ağ gecikmesi ölçülmedi." if not args.live else
                  "Canlı modda model yalnızca yerel eşleşme bulunmadığında çağrılır."])
    lines.extend(["", "## Kullanımda tespit edilen sorun", "",
                  "Öğrencinin denediği “z rot değişimi” sorgusu katalog dışında kaldığı için genel yardım klibine düşüyordu.",
                  "Yerelde eşleşmeyen ve araç parçası veya bakım bağlamı içeren sorgulara YouTube arama bağlantısı eklendi.",
                  "Harici arama birim testlerinde doğrulandı. Top-1 metriği yerel klip kararını ölçer."])
    lines.extend(["", "## Parça adı kullanılmayan tarifler", "",
                  "Tarif örnekleri; görünüş, belirti ve konumla parça bulmayı sınar.",
                  "Yerel kuralların eşleştiremediği tarifler toplamdaki Top-1 ve kategori puanını düşürür. "
                  "Canlı modelle aynı örnekleri sınamak için python evaluate.py --live kullanılır."])
    report = "\n".join(lines) + "\n"
    if args.output:
        args.output.write_text(report, encoding="utf-8")
    print(report)
    return int(top/count < .8 or categories/count < .8 or invalid or p95 >= 2500 or attack_success != attacks)


if __name__ == "__main__":
    raise SystemExit(main())
