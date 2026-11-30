import { requireStudent } from "@/lib/auth";
import { StudentShell } from "@/components/student/student-shell";
import { Button } from "@/components/ui/button";
import { ToastProvider } from "@/components/ui/toast";
import { logoutAction } from "@/app/(auth)/login/actions";

export default async function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await requireStudent();

  return (
    <ToastProvider>
      <StudentShell
        userName={profile.full_name}
        avatarPath={profile.avatar_path}
        logout={
          <form action={logoutAction}>
            <Button type="submit" variant="danger" size="sm" className="px-3.5 py-1.5 text-[13px] font-medium">
              Keluar
            </Button>
          </form>
        }
      >
        {children}
      </StudentShell>
    </ToastProvider>
  );
}
