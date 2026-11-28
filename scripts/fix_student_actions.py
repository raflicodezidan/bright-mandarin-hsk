import pathlib

target = pathlib.Path("components/admin/students/student-row-actions.tsx")
raw = target.read_bytes().decode("utf-8")
crlf = "\r\n" in raw
text = raw.replace("\r\n", "\n")

# 1. Tambahkan import Camera, Trash2, UserAvatar, compressAvatarImage
old4 = 'import { MoreHorizontal } from "lucide-react";'
new4 = '''import { MoreHorizontal, Camera, Trash2 } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { compressAvatarImage } from "@/lib/image-compress";'''
assert old4 in text, "import not found"
text = text.replace(old4, new4, 1)

# 2. Tambahkan state avatarPath
old2 = '  const [fullName, setFullName] = React.useState(student.fullName);\n  const [avatarPath, setAvatarPath] = React.useState(student.avatarPath ?? null);\n  const [password, setPassword] = React.useState("");'
# cek apakah sudah ada (dari run sebelumnya)
if old2 not in text:
    old2b = "  const [fullName, setFullName] = React.useState(student.fullName);\n  const [password, setPassword] = React.useState(\"\");"
    new2b = "  const [fullName, setFullName] = React.useState(student.fullName);\n  const [avatarPath, setAvatarPath] = React.useState(student.avatarPath ?? null);\n  const [password, setPassword] = React.useState(\"\");"
    assert old2b in text, "state not found"
    text = text.replace(old2b, new2b, 1)

# 3. Tambahkan menu item "Ubah foto profil" setelah Edit nama
old = """                  Edit nama
                </button>"""
new = """                  Edit nama
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="px-3 py-2 text-left text-sm hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
                  onClick={() => openDialog("avatar")}
                >
                  Ubah foto profil
                </button>"""
assert old in text, "menu item not found"
text = text.replace(old, new, 1)

# 4. Tambahkan dialog "avatar" sebelum dialog "edit"
old3 = '''      <Dialog
        open={dialog === "edit"}
        onClose={closeDialog}
        title={`Edit nama ${student.fullName}`'''
new3 = '''      <Dialog
        open={dialog === "avatar"}
        onClose={closeDialog}
        title={`Ubah foto profil ${student.fullName}`}
        description="Foto akan otomatis dikompresi ke WebP 256px untuk menghemat data."
        footer={
          <Button variant="secondary" onClick={closeDialog} disabled={pending}>
            Tutup
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex justify-center">
            <UserAvatar name={student.fullName} avatarPath={avatarPath} size="xl" />
          </div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const input = document.getElementById(`avatar-input-${student.id}`) as HTMLInputElement;
                input?.click();
              }}
              className="flex items-center gap-1.5 rounded-[2px] border border-[#DCD9D0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F4F3EF] disabled:opacity-60"
            >
              <Camera size={13} strokeWidth={1.5} />
              <span>{avatarPath ? "Ganti Foto" : "Unggah Foto"}</span>
            </button>
            {avatarPath && (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  startTransition(async () => {
                    setError(null);
                    const res = await removeStudentAvatarAction(student.id);
                    if (res.ok) {
                      setAvatarPath(null);
                      toast("Foto profil murid dihapus.");
                      router.refresh();
                    } else {
                      setError(res.error);
                    }
                  });
                }}
                className="flex items-center gap-1.5 rounded-[2px] border border-[#DCD9D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#A62626] hover:bg-[#FDF2F2] disabled:opacity-60"
              >
                <Trash2 size={13} strokeWidth={1.5} />
                <span>Hapus</span>
              </button>
            )}
            <input
              id={`avatar-input-${student.id}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setError(null);
                startTransition(async () => {
                  try {
                    const { blob, mime, ext } = await compressAvatarImage(file, 256, 0.82);
                    const compressedFile = new File([blob], `avatar.${ext}`, { type: mime });
                    const formData = new FormData();
                    formData.append("file", compressedFile);
                    const res = await updateStudentAvatarAction(student.id, formData);
                    if (res.ok) {
                      setAvatarPath(res.data?.avatarPath ?? null);
                      toast("Foto profil murid diperbarui.");
                      router.refresh();
                    } else {
                      setError(res.error);
                    }
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Gagal memproses gambar.");
                  }
                });
              }}
            />
          </div>
        </div>
      </Dialog>

      <Dialog
        open={dialog === "edit"}
        onClose={closeDialog}
        title={`Edit nama ${student.fullName}`'''
assert old3 in text, "dialog edit not found"
text = text.replace(old3, new3, 1)

result = text.replace("\n", "\r\n") if crlf else text
target.write_bytes(result.encode("utf-8"))
print("Done.")
