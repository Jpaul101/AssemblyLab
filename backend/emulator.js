// Simple 8086-like emulator for demonstration
let registers = { AX: 0, BX: 0, CX: 0, DX: 0 };
let flags = { ZF: 0, CF: 0, SF: 0 };
let memory = Array(256).fill(0);
let outputDiv = document.getElementById("output");
let userInputBox = document.getElementById("userInput");

function updateUI() {
    document.getElementById("AX").textContent = registers.AX;
    document.getElementById("BX").textContent = registers.BX;
    document.getElementById("CX").textContent = registers.CX;
    document.getElementById("DX").textContent = registers.DX;

    document.getElementById("ZF").textContent = flags.ZF;
    document.getElementById("CF").textContent = flags.CF;
    document.getElementById("SF").textContent = flags.SF;

    document.getElementById("memory").textContent = memory.join(" ");
}

// Parse and execute simple assembly instructions
function runCode() {
    let code = document.getElementById("code").value.split("\n");
    outputDiv.textContent = ""; // reset output
    registers = { AX: 0, BX: 0, CX: 0, DX: 0 };
    memory = Array(256).fill(0);
    
    for (let line of code) {
        line = line.trim().toUpperCase();
        if (!line) continue;

        let parts = line.split(/[\s,]+/);

        switch (parts[0]) {
            case "MOV":
                if (!isNaN(parts[2])) registers[parts[1]] = parseInt(parts[2]);
                else registers[parts[1]] = registers[parts[2]];
                break;
            case "ADD":
                registers[parts[1]] += registers[parts[2]];
                break;
            case "SUB":
                registers[parts[1]] -= registers[parts[2]];
                break;
            case "IN":
                registers[parts[1]] = parseInt(userInputBox.value) || 0;
                break;
            case "OUT":
                if (parts[1] in registers) outputDiv.textContent += registers[parts[1]] + "\n";
                else outputDiv.textContent += parts[1] + "\n";
                break;
            default:
                outputDiv.textContent += "Unknown instruction: " + line + "\n";
        }
        updateUI();
    }
}

document.getElementById("run").addEventListener("click", runCode);
document.getElementById("compile").addEventListener("click", updateUI);