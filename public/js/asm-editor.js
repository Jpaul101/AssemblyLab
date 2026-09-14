/* AssemblyLab asm-editor.js — lightweight CodeMirror 5 wrapper for assembly
 * answer boxes. Defines the x86-asm highlighting mode (idempotently, copied
 * from emulator.html) and mounts CodeMirror.fromTextArea over a <textarea> so
 * the existing form/JS still reads .value. Load AFTER codemirror.min.js.
 */
(function (global) {
  'use strict';

  function ensureMode() {
    if (!global.CodeMirror) return false;
    if (!CodeMirror.modes || !CodeMirror.modes['x86-asm']) {
      CodeMirror.defineMode('x86-asm', function () {
        var instructions = /^(mov|xchg|lea|les|lds|add|adc|sub|sbb|cmp|inc|dec|neg|mul|imul|div|idiv|and|or|xor|test|not|shl|sal|shr|sar|rol|ror|rcl|rcr|push|pop|pusha|popa|pushf|popf|jmp|jc|jnc|jna|jnb|jnae|jnbe|jng|jnge|jnl|jnle|je|jz|jne|jnz|jg|jge|jl|jle|ja|jae|jb|jbe|jo|jno|js|jns|jp|jnp|jcxz|loop|loope|loopz|loopne|loopnz|rep|repe|repz|repne|repnz|movsb|movsw|lodsb|lodsw|stosb|stosw|scasb|scasw|cmpsb|cmpsw|aaa|aas|aam|aad|daa|das|cmc|into|call|ret|retn|retf|int|iret|hlt|nop|clc|stc|cld|std|cli|sti|cbw|cwd|xlat|xlatb|in|out|wait|lahf|sahf)\b/i;
        var registers = /^(ax|bx|cx|dx|si|di|sp|bp|ip|ah|al|bh|bl|ch|cl|dh|dl|ds|es|ss|cs|flags|cf|pf|af|zf|sf|of|df|if|tf|nt|iopl|vm|rf|ac|id)$/i;
        var directives = /^(include|org|\.model|\.stack|\.data|\.code|\.exit|\.startup|end|define_|emu8086|db|dw|dd|dq|byte|word|dword|qword)/i;
        var keywords = /^(start|loop_|exit|main|subroutine)/i;
        return {
          startState: function () { return { inString: false, inComment: false }; },
          token: function (stream, state) {
            var m;
            if (stream.match(/^;.*$/)) return 'asm-comment';
            if (stream.match(/^'([^'\\]|\\.)*'/)) return 'asm-string';
            if (stream.match(/^"([^"\\]|\\.)*"/)) return 'asm-string';
            if (stream.match(/^(0x[0-9a-f]+|[0-9a-f]+h|[01]+b|[0-9]+)\b/i)) return 'asm-number';
            if (stream.match(/^[a-zA-Z_]\w*:/)) return 'asm-label';
            if (stream.match(directives)) return 'asm-directive';
            if (stream.match(instructions)) return 'asm-instruction';
            if (stream.match(registers)) return 'asm-register';
            if (stream.match(keywords)) return 'asm-label';
            if (stream.match(/^[[\](){}+\-*/=,]/)) return 'asm-operator';
            if (stream.eatSpace()) return null;
            stream.next();
            return null;
          }
        };
      });
    }
    return true;
  }

  function mount(textarea, opts) {
    opts = opts || {};
    if (!ensureMode() || !textarea) return null;
    var holder = document.createElement('div');
    holder.className = 'asm-cm-holder';
    textarea.style.display = 'none';
    textarea.setAttribute('data-cm-mounted', '1');
    textarea.parentNode.insertBefore(holder, textarea);
    var editor = CodeMirror.fromTextArea(textarea, {
      lineNumbers: true,
      lineWrapping: true,
      indentUnit: 2,
      tabSize: 2,
      indentWithTabs: true,
      theme: 'eclipse',
      mode: 'x86-asm',
      viewportMargin: 50,
      matchBrackets: true,
      readOnly: !!opts.readOnly
    });
    editor.setSize('100%', opts.height || '180px');
    editor.on('change', function () { editor.save(); });
    return editor;
  }

  global.AssemblyLabEditor = { ensureMode: ensureMode, mount: mount };
})(typeof window !== 'undefined' ? window : globalThis);
