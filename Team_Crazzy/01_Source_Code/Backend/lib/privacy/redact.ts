/**
 * Masks contact and ID numbers in free text. Personal names cannot be found
 * reliably this way; protected cases hide the whole complaint instead.
 */
const DIGIT = "[\\d०-९]";
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const AADHAAR = new RegExp(`(?<!${DIGIT})${DIGIT}{4}[\\s-]?${DIGIT}{4}[\\s-]?${DIGIT}{4}(?!${DIGIT})`, "g");
const PHONE = new RegExp(`(?<![\\d०-९-])(?:(?:\\+?91|0)[\\s-]?)?[6-9६-९](?:[\\s-]?${DIGIT}){9}(?!${DIGIT})`, "g");

export const redactContacts = (text: string): string =>
  // Phones first: "+91" plus ten digits would otherwise read as a twelve-digit ID.
  text.replace(EMAIL, "[REDACTED_EMAIL]").replace(PHONE, "[REDACTED_PHONE]").replace(AADHAAR, "[REDACTED_ID]");
