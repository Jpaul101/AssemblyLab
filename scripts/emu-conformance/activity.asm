include 'emu8086.inc'
org 100h


lea si, msgName
call print_string


mov di, offset nameBuffer   ; destination buffer
mov dx, 30                  ; max size
call get_string


lea si, msgNum
call print_string
call scan_num               ; input number into CX
mov ax, cx                  ; copy number into AX



call pthis
db 13,10,'',0

call pthis
db 13,10,'   Hello, ',0

lea si, nameBuffer
call print_string     

call pthis
db 13,10,'   Welcome to EMU8086! ',0

call pthis
db 13,10,'   You have entered number : ',0

call print_num

call pthis
db 13,10,'   Thank you and God Bless... ',0

ret


msgName db 'Enter your name: ',0
msgNum  db 13,10,'Enter a number: ',0
nameBuffer db 30 dup(0)


DEFINE_PRINT_STRING
DEFINE_PRINT_NUM
DEFINE_PRINT_NUM_UNS
DEFINE_GET_STRING
DEFINE_SCAN_NUM
DEFINE_PTHIS

end
