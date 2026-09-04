org 100h
mov ax, 0B800h
mov ds, ax

mov ch, 0Fh

mov bx, 0A0h
mov cl, 'S'
mov [bx], cx

mov bx, 0A2h
mov cl, 'A'
mov [bx], cx

mov bx, 0A4h
mov cl, 'N'
mov [bx], cx

mov bx, 0A6h
mov cl, 'T'
mov [bx], cx

mov bx, 0A8h
mov cl, 'O'
mov [bx], cx

mov bx, 0AAh
mov cl, 'S'
mov [bx], cx

ret
