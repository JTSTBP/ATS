const WordExtractor = require("word-extractor");
const { extractTextFromBuffer, parseResumeText } = require("./resumeParser");

function extractSuggestions(text) {
  const clean = text.slice(0, 180000);
  const lines = clean.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const parsed = parseResumeText(clean);
  const labeled = (labels) => {
    const pattern = new RegExp("^(?:" + labels + ")\\s*[:–—-]\\s*(.{1,180})$", "i");
    return lines.map(line => line.match(pattern)?.[1]?.trim()).find(Boolean);
  };
  const header = lines.slice(0, 12).join("\n");
  const email = header.match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i)?.[0];
  const indianPhone = value => {
    const digits = (value || "").replace(/\D/g, "");
    const number = digits.length === 12 && digits.startsWith("91") ? digits.slice(2)
      : digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
    return /^[6-9]\d{9}$/.test(number) ? number : undefined;
  };
  const phones = (header.match(/(?:\+91[\s.-]*)?[6-9](?:[\s.-]*\d){9}(?!\d)/g) || []).map(indianPhone);
  const salary = labels => {
    const amount = labeled(labels)?.match(/^(?:₹\s*|(?:INR|Rs\.?)\s*)?([\d,]+)(?:\s*(LPA|lakh(?:s)?(?: per annum)?))?$/i);
    if (!amount) return undefined;
    return amount[2] ? String(Number(amount[1].replace(/,/g, "")) * 100000) : amount[1];
  };
  const experience = labeled("total (?:work )?experience|experience in years") || parsed.experience;
  const looksLikeName = value => value && /^[\p{L}][\p{L}.’' -]{2,75}$/u.test(value)
    && value.trim().split(/\s+/).length >= 2
    && value.trim().split(/\s+/).length <= 6
    && !/\b(?:resume|profile|curriculum|vitae|engineer|manager|developer|analyst|consultant|executive|specialist|professional|designer|summary|contact|address)\b/i.test(value);
  const name = [labeled("candidate name|full name|name"), ...lines.slice(0, 4), parsed.name].find(looksLikeName);

  return Object.fromEntries(Object.entries({
    candidateName: name,
    Email: labeled("e-mail|email|email address")?.match(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i)?.[0] || email,
    Phone: indianPhone(labeled("phone|mobile|phone number|mobile number|contact number")) || phones.find(Boolean),
    currentCompany: labeled("current company|current employer|present employer"),
    Designation: labeled("current designation|designation|current job title|current role"),
    Experience: experience,
    currentCTC: salary("current ctc|current salary"),
    expectedCTC: salary("expected ctc|expected salary"),
    noticePeriod: labeled("notice period"),
    currentLocation: labeled("current location|location|based in"),
    preferredLocation: labeled("preferred location|desired location"),
    Skills: labeled("skills|technical skills|key skills") || parsed.skills?.join(", "),
    education: parsed.education,
    certifications: parsed.certifications?.join(", "),
    linkedinUrl: parsed.linkedinProfile ? (/^https?:\/\//i.test(parsed.linkedinProfile) ? parsed.linkedinProfile : "https://" + parsed.linkedinProfile) : undefined,
  }).filter(([, value]) => typeof value === "string" && value.trim()));
}

async function parseResumeAttachment(buffer, extension) {
  let text;
  if (extension === ".pdf" && buffer.subarray(0, 1024).includes("%PDF-")) {
    text = await extractTextFromBuffer(buffer, "pdf", { strict: true });
  } else if (extension === ".docx" && buffer.subarray(0, 2).toString() === "PK") {
    text = await extractTextFromBuffer(buffer, "docx", { strict: true });
  } else if (extension === ".doc" && buffer.subarray(0, 8).toString("hex") === "d0cf11e0a1b11ae1") {
    const document = await new WordExtractor().extract(buffer);
    text = [document.getBody(), document.getHeaders()].filter(Boolean).join("\n");
  }
  if (!text?.trim()) return {};
  return extractSuggestions(text);
}

module.exports = { parseResumeAttachment };
