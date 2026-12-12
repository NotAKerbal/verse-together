# Come, Follow Me lesson covers

Every displayed lesson receives a cover through `src/features/comeFollowMe/lessonCovers.ts`. Add a specific cover when publishing a new guide; scheduled weeks without one use the landscape fallback.

## Image policy

Never generate or AI-edit a depiction of Jesus Christ/the Savior. Use verified historical public-domain or appropriately licensed artwork for such images, with visible artist and source credits. AI-generated covers in this directory contain landscapes or objects only, with no people or divine figures. These are devotional illustrations, not archaeological reconstructions.

## Historical artwork (existing assets, unchanged)

- `/cfm/art/bloch-gethsemane.webp`: Carl Bloch, *Christ in Gethsemane*, 1873. [Wikimedia Commons source](https://commons.wikimedia.org/wiki/File:Carl_Heinrich_Bloch_-_Gethsemane.jpg). Public Domain Mark 1.0; source identifies the painting and faithful reproduction as public domain. Used for October 5, 2026. No generative edits.
- `/cfm/art/tissot-good-shepherd.webp`: James Tissot, *The Good Shepherd (Le bon pasteur)*, 1886–1894, Brooklyn Museum. [Wikimedia Commons source](https://commons.wikimedia.org/wiki/File:Brooklyn_Museum_-_The_Good_Shepherd_(Le_bon_pasteur)_-_James_Tissot_-_overall.jpg). Public Domain Mark 1.0; source identifies the painting and faithful reproduction as public domain. Used for September 28, 2026. No generative edits.
- `/cfm/art/tissot-good-shepherd.webp` (reused): Also used for November 2, 2026, for the Ezekiel 34 shepherd theme. Same existing painting and asset; alt text, full credit, and CSS focus 50% 12% preserved. No generation, AI edits, or new asset. Public-domain metadata reverified at the existing Wikimedia Commons source.

Both source pages independently checked during this redesign. The original files remain intact; CSS may frame them in cover cards.

## Generated covers

Generated with the built-in image_gen tool, then encoded as WebP (quality 86). All three outputs were visually inspected: no people or depictions of the Savior appear.

### jeremiah-potter.webp

Final prompt:

> Use case: historical-scene. Asset type: wide landscape cover art for a Jeremiah 1–3;7;16–18;20 Come Follow Me scripture lesson. Primary request: a half-formed clay vessel centered on an ancient wooden potter's wheel in a quiet Judean pottery workshop, a few finished earthen vessels in soft background, warm light through a stone doorway. Style: painterly oil landscape, rich visible brush texture, restrained earth ochre and olive tones, dignified and contemplative. Composition: wide 3:2, objects fill central horizontal band for 16:9 cropping. No text. Absolutely NO people, NO hands, NO human figures, NO Jesus, NO Savior, NO deities, NO angels, NO religious figure depictions. No watermark.

### zion-dawn.webp

Final prompt:

> Use case: historical-scene. Asset type: wide landscape cover art for Isaiah 58–66, The Redeemer Shall Come to Zion, a Come Follow Me scripture lesson. Primary request: ancient Jerusalem's warm limestone rooftops and low stone walls across rolling Judean hills, an olive tree in foreground, radiant gentle dawn breaking through clouds. No modern buildings. Style: painterly oil landscape with rich visible brush texture, muted sage and warm gold palette, reverent and hopeful. Wide 3:2 composition, landscape fills central horizontal band for 16:9 cropping. No text. Absolutely NO people, NO human figures, NO Jesus, NO Savior, NO deities, NO angels, NO religious figure depictions. No watermark.

### scripture-landscape.webp

Final prompt:

> Use case: historical-scene. Asset type: wide cover art for Old Testament Come Follow Me lessons without a bespoke cover. Primary request: a peaceful ancient Judean landscape, winding footpath between olive trees on sunlit terraced hills, distant pale mountains and warm morning sky. Style: painterly oil landscape with textured brushwork, muted olive, sandstone and soft golden light, contemplative scripture study mood. Wide 3:2 composition suitable for 16:9 cropping. No text. Absolutely NO people, NO human figures, NO Jesus, NO Savior, NO deities, NO angels, NO religious figure depictions. No watermark.

### scripture-landscape.webp (reused for November 16, 2026)

Used for the Hosea 1–6; 10–14; Joel week, for its olive trees and terraced fields (Hosea 14:6; 10:12). The existing generated asset is reused unchanged: no new generation, AI edits, or new file. It is the same image as the fallback cover, given its own entry with a lesson-specific alt text and CSS focus 15% 45%; the 2.4:1, 16:9, 1.35:1, 1:1 and 4:5 crops were checked and keep the olive tree and path in frame. No people and no depiction of the Savior.

### zion-dawn.webp (reused for December 7, 2026)

Used for the Haggai 1–2; Zechariah 1–4; 7–14 week, for its hilltop city of pale stone at dawn (Zechariah 8:3–5). The existing generated asset (1536×1024, 487,524 bytes, SHA-256 `c55f86bdc2b3a8e43e817c43c1f6b465193cdc881fd286d2052407c8ffd715c1`) is reused unchanged: no new generation, AI edits, or new file. It keeps its October 12 entry and gains its own entry with a lesson-specific alt text and CSS focus 100% 45%; the 2.4:1, 16:9, 3:2, 1.35:1, 1:1 and 4:5 crops were checked and keep the city and the large building on its heights in frame (the olive tree is cut at 1:1 and 4:5). It is a devotional landscape, not a reconstruction of Jerusalem or its temple in Haggai's and Zechariah's day: the city walls were not rebuilt until Nehemiah, so the alt text names neither the city nor the building. No people and no depiction of the Savior.

### Library artwork (reused for December 14 and December 28, 2026)

December 14, 2026 uses `/art/browse-oldtestament.webp`, a scroll beneath an olive tree above a valley, and December 28, 2026 uses `/art/browse-newtestament.webp`, an empty fishing boat on a lakeshore. Both are the existing 640×640 Library cards, reused unchanged with lesson-specific alt text and CSS focus. No new generation, AI edits, or new file. Their generation and policy check are recorded in [`public/art/README.md`](../../art/README.md#library-cards-8-files). No people and no depiction of the Savior.

## Historical painting covers

### rembrandt-jeremiah.webp

Used for October 26, 2026. Rembrandt van Rijn, *Jeremiah Lamenting the Destruction of Jerusalem*, 1630, Rijksmuseum. [Wikimedia Commons source](https://commons.wikimedia.org/wiki/File:Rembrandt_-_Jeremiah_lamenting.jpg). Public Domain Mark 1.0, verified on the accessed source page. Original 1992×2532; non-generative thumbnail resized to 1180×1500 and encoded as WebP (quality 88), 212,612 bytes, SHA-256 `9af446f23fbc5678e9b4a560fad0b7d647603ed4a6276c87be9d8f60fbb9fd4b`. CSS focus 50% 38%; the 16:9 crop was visually checked. No AI generation or edits, and no depiction of the Savior.

### riviere-daniels-answer.webp

Used for November 9, 2026. Briton Rivière, *Daniel's Answer to the King*, 1890, oil on canvas, Manchester Art Gallery (1937.123). [Wikimedia Commons source](https://commons.wikimedia.org/wiki/File:Daniel%27s_Answer_to_the_King,_by_Briton_Riviere,_GMIII_MCAG_1937_123-001.jpg). The accessed page licenses it as PD-Art and PD-old-auto-expired (the artist died in 1920). The Commons original (1200×772, SHA-1 `8500341eb4577b90cab6a305ee27e96a3afe4d35`) is byte-identical to the [archived Manchester Art Gallery image](https://web.archive.org/web/20200609161444/https://manchesterartgallery.org/media/200/270/GMIII_MCAG_1937_123.1200x1200.jpg) cited on that page. Encoded at the same size as WebP (quality 88), 166,778 bytes, SHA-256 `1ee2542da1b4f751e741ddbf30eff2b10a3fdec4489d7631725682e7f3ba8bb3`. CSS focus 30% 30%; 3:2, 2.4:1, 1.35:1, 1:1 and 4:5 crops were visually checked and keep Daniel and the lions in frame. No AI generation or edits, and no depiction of the Savior.

### gassel-jonah-plate.webp

Used for November 23, 2026. Lucas Gassel (Flemish, ca. 1495/1500–ca. 1570), *Landscape with a Ship and Jonah and the Whale*, ca. 1560–70, etching and engraving (a print, not a painting; plate 15.4 × 20.5 cm, sheet 18.8 × 25.3 cm), The Metropolitan Museum of Art, Drawings and Prints, accession 1999.360.4 ([object 349348](https://www.metmuseum.org/art/collection/search/349348)). The Met's Open Access API record gives the artist, date and medium and marks it public domain; the [Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Landscape_with_a_Ship_and_Jonah_and_the_Whale_MET_DP875195.jpg) is CC0 1.0 (Met Open Access), and its embedded XMP rights also point to CC0. Commons lists the artist as "Anonymous, Netherlandish" while its caption names Lucas Gassel; the credit follows the Met. The Commons original (3039×2246, 3,357,696 bytes, SHA-256 `0587752923b313c11438c3152f09c422675e74eb584202a66d0acea07037ef43`) was cropped to the plate, removing the paper margin and a handwritten "70", resized with Lanczos to 1600×1207 and encoded as WebP (quality 88), 879,726 bytes, SHA-256 `092007e49384c0bc7c54933012d38600565b657d52a6f4b62a8901b4d143b153`. The cover schema has no kind for prints, so it uses `painting`, the credited historical-artwork kind. CSS focus 62% 95%; the 2.4:1, 16:9, 3:2, 1.35:1, 1:1 and 4:5 crops were checked and keep the ship and the fish's mouth in frame (the shore scene at lower left is partly cut at 1:1 and 4:5). No AI generation or edits, and no depiction of the Savior.

### assyrian-siege-relief-1600.webp

Used for November 30, 2026, as historical context for the Assyrian empire in Micah, Nahum and Zephaniah, not as an illustration of a particular biblical event. *Relief fragment: siege of a city by Assyrian troops*, Assyrian, Neo-Assyrian period, ca. 704–681 BCE, gypsum alabaster, 83.2 × 60.3 cm, from Nineveh (Mesopotamia), by an unnamed sculptor. The Metropolitan Museum of Art, Ancient West Asian Art, accession 32.143.15 ([object 322622](https://www.metmuseum.org/art/collection/search/322622)), Gift of John D. Rockefeller Jr., 1932. The Met's Open Access API record gives these details and marks it public domain; the [Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Relief_fragment-_siege_of_a_city_by_Assyrian_troops_MET_DP-13006-002.jpg) is CC0 1.0 (Met Open Access). The record names neither the campaign nor the city shown, so the credit and alt text name none. The Commons original (4000×3207, 2,976,359 bytes, SHA-256 `92a2f75dff9de1cdd677bfdfcfb5067b2f683031a47d9f722c385ce2da590ec0`) has the same SHA-1 as the Met API's primary image. It was resized uncropped with Lanczos to 1600×1283 and encoded as WebP (quality 88), 274,134 bytes, SHA-256 `918f6ae6f64a8556bd8cf9a850d0ff5d35e7f8fea5b43280d16164460b33e5e3`. A relief is not a painting, but the cover schema has no kind for sculpture, so it uses `painting`, the credited historical-artwork kind. CSS focus 40% 30%; the lesson hero (about 2.4:1 on desktop, 1.35:1 on phones) and the 3:2 cards were checked and keep both climbing soldiers in frame, while the wide crops cut the lower archers. No AI generation or edits, and no depiction of the Savior or any divine figure.
