async function runProgram() {
    const code = document.getElementById("code").value;
    const userInput = document.getElementById("userInput").value;

    const response = await fetch("http://localhost:3000/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, input: userInput })
    });

    const data = await response.json();

    // Show output
    document.getElementById("output").innerText = data.output;

    // Update registers
    document.getElementById("AX").innerText = data.registers.AX;
    document.getElementById("BX").innerText = data.registers.BX;
    document.getElementById("CX").innerText = data.registers.CX;
    document.getElementById("DX").innerText = data.registers.DX;
}