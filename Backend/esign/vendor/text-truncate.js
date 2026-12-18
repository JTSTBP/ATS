// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateToWholeCharacters = truncateToWholeCharacters;
const whole_characters_ts_1 = require("./whole-characters.js");
// Shortens text to at most maxLength UTF-16 code units, cutting only between
// whole characters, so an emoji (or a letter with its accent) is kept or
// dropped in one piece. A plain slice can leave half of a surrogate pair,
// which makes encodeURIComponent and UTF-8 encoders throw.
function truncateToWholeCharacters(value, maxLength) {
    const wellFormed = (0, whole_characters_ts_1.toWellFormedText)(value);
    if (wellFormed.length <= maxLength) {
        return wellFormed;
    }
    let result = "";
    for (const segment of (0, whole_characters_ts_1.splitIntoWholeCharacters)(wellFormed)) {
        if (result.length + segment.length > maxLength) {
            break;
        }
        result += segment;
    }
    return result;
}
