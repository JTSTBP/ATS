// SignuDoc (c) 2026 Nyllon Software. MIT. See THIRD_PARTY_NOTICES.md
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.labelFieldAppearanceStreams = labelFieldAppearanceStreams;
const pdf_lib_1 = require("pdf-lib");
/**
 * Labels a form's field appearance streams as Form XObjects where the
 * program that filled the form left /Subtype out.
 *
 * Viewers forgive a missing /Subtype on a live widget, so the filled form
 * looks right while it is prepared and signed. Flattening draws each
 * appearance with the `Do` operator, and readers then skip any stream that
 * is not a Form XObject, so those values vanish from the sealed copy. Call
 * this before `getForm().flatten()`. Returns how many streams it labelled.
 *
 * A Form XObject also needs a /BBox, and readers skip one without it, so an
 * appearance stream that has none gets the widget's own size, which is what
 * viewers assume for it on a live form.
 */
function labelFieldAppearanceStreams(document) {
    let labelled = 0;
    let fields;
    try {
        fields = document.getForm().getFields();
    }
    catch {
        return 0;
    }
    for (const field of fields) {
        for (const widget of field.acroField.getWidgets()) {
            const appearances = widget.dict.lookup(pdf_lib_1.PDFName.of("AP"));
            if (!(appearances instanceof pdf_lib_1.PDFDict)) {
                continue;
            }
            const { width, height } = widget.getRectangle();
            const widgetBox = document.context.obj([0, 0, width, height]);
            for (const key of ["N", "D", "R"]) {
                const entry = appearances.lookup(pdf_lib_1.PDFName.of(key));
                // An entry is either one stream or a dictionary of streams by state.
                const streams = entry instanceof pdf_lib_1.PDFStream
                    ? [entry]
                    : entry instanceof pdf_lib_1.PDFDict
                        ? entry
                            .values()
                            .map((value) => document.context.lookup(value))
                            .filter((value) => value instanceof pdf_lib_1.PDFStream)
                        : [];
                for (const stream of streams) {
                    if (stream.dict.get(pdf_lib_1.PDFName.of("Subtype")) === undefined) {
                        stream.dict.set(pdf_lib_1.PDFName.of("Type"), pdf_lib_1.PDFName.of("XObject"));
                        stream.dict.set(pdf_lib_1.PDFName.of("Subtype"), pdf_lib_1.PDFName.of("Form"));
                        labelled += 1;
                    }
                    if (!(stream.dict.lookup(pdf_lib_1.PDFName.of("BBox")) instanceof pdf_lib_1.PDFArray)) {
                        stream.dict.set(pdf_lib_1.PDFName.of("BBox"), widgetBox);
                    }
                }
            }
        }
    }
    return labelled;
}
