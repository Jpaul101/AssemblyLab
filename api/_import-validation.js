const crypto = require("crypto");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

    return {
        ok: errors.length === 0,
        errors,
        values: { ...values, year_level: yearLevel }
    };
}

module.exports = { makeTemporaryPassword, validateStudentInput };