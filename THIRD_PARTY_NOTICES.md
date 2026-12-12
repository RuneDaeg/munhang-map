# Third-party notices

문항맵 자체 코드는 MIT 라이선스이며 전문은 [LICENSE](./LICENSE)에 있습니다. 아래는 문항맵에 포함된 제3자 자료의 출처와 고지이며, 각각의 조건이 별도로 적용됩니다.

## 이용·보호 안내의 출처

문항맵의 이용 항목과 허용 범위는 제작·권리자 Rune이 게시한 [도름스 앱 페이지](https://dorms.school/apps/adf5bd62-4678-4343-b55d-3e70e02e3b1a)의 안내 버전 1을 따릅니다. 공개 안내 작성에 사용한 도구는 **dorms-check 0.8.2 · Team DoRm · 교사 홍창욱 제작**입니다. 도구에는 DoRms Member Community License 1.0이 적용되며, 문항맵 실행본에는 공개 안내 결과물만 포함됩니다. [도구 고정 리비전](https://github.com/shinnanchanguk/dorms-check/tree/aa0abbc9281d05e306bfb132c0b00db1663bfb78) · [도구 라이선스](https://github.com/shinnanchanguk/dorms-check/blob/aa0abbc9281d05e306bfb132c0b00db1663bfb78/LICENSE)

## PDF equation-character recovery

### PDF character maps

The local renderer includes the PDF.js distribution's Adobe character maps in `pdf-cmaps/` for reading encoded text offline. Copyright 1990–2009 Adobe Systems Incorporated. The complete upstream copyright notice, redistribution conditions and disclaimer are included in `pdf-cmaps/LICENSE` alongside the maps. [PDF.js](https://github.com/mozilla/pdf.js)

### Embedded equation glyphs

- `lib/pdf-text.ts` uses the PDF's font name, private-use code and a verified glyph-outline fingerprint to recover a bounded set of characters.
- HyhwpEQ font software and outlines are **not bundled or redistributed**. Only semantic character values and check fingerprints are included. Embedded data is read in memory from a user-supplied PDF and released with that PDF.
- Background reference on font-version differences: [이승준, 한글 수식 커스텀 폰트 만들기](https://leesj.me/hwp-custom-equation/). No code or font files were copied from this reference. The checks and character values were independently implemented and visually verified using the supplied PDF.

## HWPX base skeleton and packaging rules

- Project: [jkf87/hwpx-skill](https://github.com/jkf87/hwpx-skill)
- Revision used: `96a2633f23a08f707679d7e212ebdc59948260e6`
- License: MIT, as declared by the upstream README
- Incorporated material: files under `templates/base/`, copied to `public/hwpx-template/`
- Adapted behavior: Workflow A packaging requirements, base-template style reuse, required `secPr`/`colPr`, unique paragraph/object IDs, XML escaping, `mimetype` as the first stored ZIP entry, removal of stale `linesegarray`, preview-text refresh, native table/cell structure and matching row geometry. App-generated table border styles are appended without replacing the template's character styles.

Copyright (c) jkf87 and the hwpx-skill contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The upstream repository declares MIT in its README; it carries no separate `LICENSE` file at the pinned revision, so the permission notice above is reproduced here to satisfy the MIT attribution requirement when this project is redistributed.

## Hancom public document format and native equation language

본 제품은 한글과컴퓨터의 한글 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

- `lib/hwpx-math.ts` independently converts supported KaTeX MathML structures into native Hancom equation commands and an HWPX equation object.
- References: [Hancom Equation Commands](https://help.hancom.com/hoffice/multi/en_us/hwp/insert/equation/equation(explanation).htm) and [Hancom Equation Fonts](https://help.hancom.com/hoffice/multi/ko_kr/hwp/insert/equation/equation(font).htm).
- Hancom application binaries and equation-font files are not bundled. The public-format attribution does not change the separate licenses of this application or the incorporated third-party materials.

## Achievement-standard dataset

- Project: [pblsketch/worksheet-grab](https://github.com/pblsketch/worksheet-grab)
- Pinned source: [data at revision 090e24e331f779a2e329cf686c5c5444f9221ca9](https://github.com/pblsketch/worksheet-grab/tree/090e24e331f779a2e329cf686c5c5444f9221ca9/data)
- License: MIT
- Incorporated material: `data/achievement-standards.csv`, copied to `public/data/achievement-standards.csv`

Copyright (c) 2026 pblsketch

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## KaTeX

- Project: [KaTeX](https://github.com/KaTeX/KaTeX)
- Version used: `0.18.5`
- License: MIT
- Use: browser-side rendering of user-entered LaTeX math and MathML parsing input for native document equation conversion

Copyright (c) 2013-2020 Khan Academy and other contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
