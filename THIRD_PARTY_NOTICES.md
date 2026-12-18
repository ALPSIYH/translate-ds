# Third-party notices

## Open Chinese Convert (OpenCC)

The two character sets in `lib/segment.js` (`SIMPLIFIED_ONLY_CHARS` and
`TRADITIONAL_ONLY_CHARS`) are adapted from the [OpenCC](https://github.com/BYVoid/OpenCC)
single-character conversion dictionaries by BYVoid and the OpenCC contributors.

- [Simplified to Traditional dictionary](https://github.com/BYVoid/OpenCC/blob/master/data/dictionary/STCharacters.txt)
- [Traditional to Simplified dictionary](https://github.com/BYVoid/OpenCC/blob/master/data/dictionary/TSCharacters.txt)
- [Apache License 2.0](LICENSES/OpenCC.txt)

The extension uses selected characters as two membership lists to estimate a
passage's script. The lists omit the original character-to-character mappings
and do not implement conversion. This snapshot does not include the OpenCC
executable, its runtime libraries, or phrase dictionaries.

The MIT license for Translate DS does not replace the license for these lists.
