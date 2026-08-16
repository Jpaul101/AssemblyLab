class Simple8086 {

    constructor() {

        this.registers = {
            AX:0,
            BX:0,
            CX:0,
            DX:0
        };

        this.lines = [];
        this.pointer = 0;

    }

    load(code){

        this.lines = code.split("\n");
        this.pointer = 0;

    }

    step(){

        if(this.pointer >= this.lines.length) return null;

        let line = this.lines[this.pointer].trim().toUpperCase();

        if(line === ""){
            this.pointer++;
            return line;
        }

        if(line.startsWith("MOV")){

            const parts = line.replace("MOV","").split(",");
            const reg = parts[0].trim();
            const val = parseInt(parts[1]);

            this.registers[reg] = val;

        }

        if(line.startsWith("ADD")){

            const parts = line.replace("ADD","").split(",");
            const r1 = parts[0].trim();
            const r2 = parts[1].trim();

            this.registers[r1] += this.registers[r2];

        }

        if(line.startsWith("SUB")){

            const parts = line.replace("SUB","").split(",");
            const r1 = parts[0].trim();
            const r2 = parts[1].trim();

            this.registers[r1] -= this.registers[r2];

        }

        if(line.startsWith("INC")){

            const reg = line.replace("INC","").trim();
            this.registers[reg]++;

        }

        if(line.startsWith("DEC")){

            const reg = line.replace("DEC","").trim();
            this.registers[reg]--;

        }

        this.pointer++;

        return line;

    }

}