const crypto = require("crypto");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validCalendarDate(year, month, day) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
        date.getUTCMonth() + 1 === month &&
        date.getUTCDate() === day;
}

/** Normalize supported spreadsheet date formats to YYYY-MM-DD, or null. */
function normalizeDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        const year = value.getUTCFullYear();
        const month = value.getUTCMonth() + 1;
        const day = value.getUTCDate();
        return validCalendarDate(year, month, day) ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
    }

    const text = String(value || "").trim();
    if (!text) return null;

    let year;
    let month;
    let day;
    let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (match) {
        year = Number(match[1]);
        const first = Number(match[2]);
        const second = Number(match[3]);
        if (first > 12 && second <= 12) {
            day = first;
            month = second;
        } else {
            month = first;
            day = second;
        }
    } else {
        match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
        if (!match) return null;
        const first = Number(match[1]);
        const second = Number(match[2]);
        year = Number(match[3]);
        // Slash dates use DD/MM when the first value cannot be a month;
        // otherwise retain the existing US-style MM/DD convention.
        if (first > 12 && second <= 12) {
            day = first;
            month = second;
        } else {
            month = first;
            day = second;
        }
    }

    if (!validCalendarDate(year, month, day)) return null;
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function makeTemporaryPassword() {
    return crypto.randomBytes(12).toString("base64url");
}

function validateStudentInput(input) {
    const values = {
        email: String(input?.email || "").trim().toLowerCase(),
        firstname: String(input?.firstname || "").trim(),
        lastname: String(input?.lastname || "").trim(),
        program: String(input?.program || "").trim(),
        section: String(input?.section || "").trim(),
        year_level: String(input?.year_level ?? "").trim(),
        birthday: String(input?.birthday || "").trim(),
        student_id: String(input?.student_id || "").trim()
    };
    const errors = [];

    if (!values.email) errors.push("Email is required");
    else if (values.email.length > 254 || !EMAIL_PATTERN.test(values.email)) errors.push("Email format is invalid");
    for (const [label, key] of [["Firstname", "firstname"], ["Lastname", "lastname"], ["Program", "program"], ["Section", "section"], ["Student ID", "student_id"]]) {
        if (!values[key]) errors.push(`${label} is required`);
        else if (values[key].length > 120) errors.push(`${label} is too long`);
    }

    const yearLevel = Number(values.year_level);
    if (!values.year_level) errors.push("Year level is required");
    else if (!Number.isInteger(yearLevel) || yearLevel < 1 || yearLevel > 6) errors.push("Year level must be between 1 and 6");

    const birthday = normalizeDate(values.birthday);
    if (!values.birthday) errors.push("Birthday is required");
    else if (!birthday) errors.push("Birthday is not a valid calendar date");

    return {
        ok: errors.length === 0,
        errors,
        values: { ...values, year_level: yearLevel, birthday }
    };
}

module.exports = { normalizeDate, makeTemporaryPassword, validateStudentInput };