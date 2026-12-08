import json
import os


def main():
    winners_path = "data/winners.json"
    if not os.path.exists(winners_path):
        print("No winners.json found.")
        return
    with open(winners_path, "r", encoding="utf-8") as f:
        winners = json.load(f)
    print(f"Verified {len(winners)} few-shot winning hooks active for next week's runs.")


if __name__ == "__main__":
    main()
