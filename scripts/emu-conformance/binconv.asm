include 'emu8086.inc'

org 100h

.data
num dw ?
count dw 0

.code
start:

    print "Input a decimal number: "
    call scan_num
    mov ax, cx
    mov bx, 2

    mov si, 0

convert:
    xor dx, dx
    div bx
    push dx
    inc si
    cmp ax, 0
    jne convert


    printn ""
    printn ""
    print "The equivalent binary form is "

print_bin:
    pop dx
    add dl, 30h
    mov ah, 02h
    int 21h
    dec si
    jnz print_bin

    ret

define_scan_num
define_print_num
define_print_num_uns

end start
