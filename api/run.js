// Serverless function: POST /run
// Simulates simple 8086 assembly code execution (assembly code simulator)
// Ported from backend/server.js POST /run endpoint

const { handleOptions, sendJson } = require("./_supabase");

module.exports = async (req, res) => {
  // Handle CORS preflight
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  const { code, input } = req.body || {};

  let registers = { AX: 0, BX: 0, CX: 0, DX: 0 };
  let output = "";
  let steps = "";
  let userValue = ""; // store user input as a separate variable

  const lines = (code || "").split("\n");

  for (let line of lines) {
    line = line.trim().toUpperCase();

    if (line.startsWith("MOV AX,")) {
      registers.AX = parseInt(line.split(",")[1]);
      steps += `➡️ ${line}\n`;
    } else if (line.startsWith("MOV BX,")) {
      registers.BX = parseInt(line.split(",")[1]);
      steps += `➡️ ${line}\n`;
    } else if (line === "ADD AX,BX") {
      registers.AX += registers.BX;
      steps += `➡️ ${line}\n`;
    } else if (line === "INPUT") {
      userValue = input; // store user input in a separate variable
      steps += `➡️ INPUT\n`;
      output += `User entered: ${userValue}\n`;
    } else if (line === "PRINT") {
      output += `Hello ${userValue}!\n`; // print user input
      steps += `➡️ PRINT\n`;
    }
  }

  return sendJson(res, 200, { registers, steps, output });
};
