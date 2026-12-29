# Digital Ballistics: demo

**Open the demo: https://ara-5.github.io/digital-ballistics-demo/**

Most deepfake tools ask, "Is this file fake?" Digital Ballistics asks, "Which other cases is this connected to?" It compares reported scam calls, shows which ones may come from the same gang, and explains why.

This is an entry for the Dubai Police DeepfakeX Challenge (Deepfake Detection & Analysis track). It is an independent project and is not affiliated with Dubai Police.

All 86 cases are invented and every voice is computer-generated. No real person, victim or account is shown.

## Try it in two minutes

1. Under "Check a message yourself", choose **Same gang, new caller**, then **Possible copycat**. The same script gives two different answers, because only the first shares an account.
2. On the map, select a line between two cases to see the evidence and listen to both calls. Then confirm or reject the link.
3. Above the map, choose **Voice only** or **AI tool only**. The red lines are wrong links, which is why one clue is not enough.
4. Under "Test set", choose **Fourth**, the hardest test, to see what the system misses.

Nothing you type leaves your browser.

## How it decides

It looks at four types of evidence: the cloned voice, traces left by the AI voice tool, the wording of the script (also across Arabic and English), and shared phone numbers, accounts, websites or wallets.

| Result | What it needs |
|---|---|
| **Same gang** | A shared detail and a second type of evidence. A shared private account or wallet, or two shared details, is enough by itself |
| **Shared detail, needs checking** | One shared phone number or website, and nothing else |
| **Same script** | Matching wording, but no shared detail, so it may be a copycat |

A similar voice or the same AI tool never links two cases by itself. Public hotlines on the system's list are ignored, because scammers can fake them. An investigator makes every final decision.

## How well it works

In the two latest tests, separate AIs that had not seen the rules wrote the calls. The rules were fixed before anyone read them, each test was run once, and the links were saved before the answers were opened.

| Test | Pairs from the same gang | Found | Wrong links |
|---|---|---|---|
| Fourth set (hard) | 12 | 2 | 0 |
| Fifth set (easy) | 7 | 7 | 0 |

- In the easy set, matching shared details alone would have found the same 7 pairs.
- After the hard test, "Shared detail, needs checking" was added. The demo now shows 5 of those 12 pairs, but the 3 extra ones were already known to be right, so they are not a test result.
- These are invented cases, so none of this is an accuracy figure for real ones. That needs a pilot on solved cases.
- The Arabic was written and spoken by computer, and no native speaker has checked it yet.

A link is a lead for an investigator, never proof.

## What is in this repository

This repository holds only the demo page and its recordings. The part that analyses the recordings runs beforehand and is kept separately.

| File | What it does |
|---|---|
| `index.html` | The page, the map and the case details |
| `engine.js` | The text rules, used to check a pasted message in the browser |
| `tools.js` | The message check, the list of what to act on first and the draft public warnings |
| `data.js` | The invented cases, links, evidence and test results |
| `meaning.json` | Data for comparing scripts across languages |
| `audio/` | The computer-generated calls |

To run it on your own computer, download the repository, run `python -m http.server 8000` in its folder and open http://localhost:8000.

## Built with

| Used for | Software | Licence |
|---|---|---|
| Making the voices | Kokoro, SILMA TTS, CATT | Apache 2.0 (SILMA's code is MIT) |
| Making the voices | OpenVoice v2, SpeechT5 | MIT |
| Speech recognition | Whisper | MIT |
| Comparing voices | SpeechBrain ECAPA-TDNN | Apache 2.0 |
| Comparing meaning across languages | paraphrase-multilingual-MiniLM-L12-v2 | Apache 2.0 |
| Running that model in the browser, only if you ask for it | Transformers.js | Apache 2.0 |

## Licence

Copyright (c) 2026 ara-5. All rights reserved. You may view and run the demo, and Dubai Police may assess it for the challenge. Anything else needs permission first. See [LICENSE](LICENSE).
