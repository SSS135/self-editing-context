"""Run inside a container of ours: tells the kernel that the files of this container's image are not needed in the page cache, so that the memory goes back to Windows. Changes no file, needs no rights."""
import os
n=0
for d,ds,fs in os.walk('/'):
    ds[:]=[x for x in ds if d!='/' or x not in('proc','sys','dev')]
    for f in fs:
        try:
            fd=os.open(os.path.join(d,f),os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW)
            try:os.posix_fadvise(fd,0,0,os.POSIX_FADV_DONTNEED);n+=1
            finally:os.close(fd)
        except OSError:pass
print(n)
