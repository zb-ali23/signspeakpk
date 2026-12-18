# Bilingual sentence review fixtures

These synthetic gloss sequences exercise English and Urdu sentence generation. They describe expected meaning for reviewer comparison. They are not annotated PSL recordings or a verified representation of natural PSL grammar. For each configured-provider run, capture status and latency and have a bilingual human reviewer assess preserved meaning, additions, grammar, and unsupported guesses. The paired automated smoke tests use identical glosses in both languages. Human meaning review remains pending. The current renderer supports the documented synthetic grammar and withholds unsupported combinations. Urdu slash-separated forms indicate unspecified gender.

| ID | Synthetic glosses | English target meaning | Urdu target meaning |
| --- | --- | --- | --- |
| 01 | HELLO | Hello. | سلام۔ |
| 02 | THANK-YOU | Thank you. | شکریہ۔ |
| 03 | I WANT WATER | I want water. | مجھے پانی چاہیے۔ |
| 04 | I NOT WANT WATER | I do not want water. | مجھے پانی نہیں چاہیے۔ |
| 05 | YOU WANT WATER | You want water. | آپ کو پانی چاہیے۔ |
| 06 | WHERE WATER | Where is the water? | پانی کہاں ہے؟ |
| 07 | WHERE SCHOOL | Where is the school? | اسکول کہاں ہے؟ |
| 08 | YOU GO WHERE | Where are you going? | آپ کہاں جا رہے ہیں؟ |
| 09 | I GO SCHOOL TODAY | I am going to school today. | میں آج اسکول جا رہا/رہی ہوں۔ |
| 10 | I GO SCHOOL TOMORROW | I will go to school tomorrow. | میں کل اسکول جاؤں گا/گی۔ |
| 11 | I NOT GO SCHOOL TODAY | I am not going to school today. | میں آج اسکول نہیں جا رہا/رہی ہوں۔ |
| 12 | I NOT GO SCHOOL TOMORROW | I will not go to school tomorrow. | میں کل اسکول نہیں جاؤں گا/گی۔ |
| 13 | YOU GO SCHOOL TODAY | You are going to school today. | آپ آج اسکول جا رہے ہیں۔ |
| 14 | YOU GO SCHOOL TOMORROW | You will go to school tomorrow. | آپ کل اسکول جائیں گے۔ |
| 15 | YOU NOT GO SCHOOL TODAY | You are not going to school today. | آپ آج اسکول نہیں جا رہے ہیں۔ |
| 16 | TODAY YOU GO WHERE | Where are you going today? | آپ آج کہاں جا رہے ہیں؟ |
| 17 | TOMORROW YOU GO WHERE | Where will you go tomorrow? | آپ کل کہاں جائیں گے؟ |
| 18 | I GO SCHOOL PAST | I went to school. | میں اسکول گیا/گئی تھا/تھی۔ |
| 19 | I NOT GO SCHOOL PAST | I did not go to school. | میں اسکول نہیں گیا/گئی تھا/تھی۔ |
| 20 | YOU NOT WANT WATER | You do not want water. | آپ کو پانی نہیں چاہیے۔ |
| 21 | NOT | Withhold incomplete translation. | نامکمل ترجمہ روکیں۔ |
| 22 | WANT | Withhold when the subject and object are missing. | فاعل اور مفعول کی عدم موجودگی میں ترجمہ روکیں۔ |
| 23 | I WANT UNKNOWN | Withhold when a label is unmapped. | نامعلوم لیبل پر ترجمہ روکیں۔ |
| 24 | TODAY TOMORROW | Withhold when the temporal relation is unclear. | زمانی تعلق واضح نہ ہونے پر ترجمہ روکیں۔ |

