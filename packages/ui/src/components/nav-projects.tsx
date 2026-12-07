import { FileText } from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

export function NavProjects({
  files,
  selected,
  dirty,
  error,
  onSelect,
}: {
  files: string[] | undefined;
  selected: string | undefined;
  dirty: boolean;
  error: string;
  onSelect: (file: string) => void;
}) {
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarGroup role="navigation" aria-label="File konteks">
      <SidebarGroupLabel>.contextant</SidebarGroupLabel>
      {files?.length ? (
        <SidebarMenu>
          {files.map((file) => (
            <SidebarMenuItem key={file}>
              <SidebarMenuButton
                type="button"
                aria-label={file}
                aria-current={selected === file ? "page" : undefined}
                isActive={selected === file}
                tooltip={dirty && selected !== file ? undefined : file}
                disabled={dirty && selected !== file}
                onClick={() => {
                  onSelect(file);
                  setOpenMobile(false);
                }}
              >
                <FileText aria-hidden="true" />
                <span>{file}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      ) : (
        <p className="px-2 text-sm text-muted-foreground group-data-[collapsible=icon]:hidden">
          {files
            ? "Belum ada file."
            : error
              ? "Daftar tidak tersedia."
              : "Memuat file…"}
        </p>
      )}
    </SidebarGroup>
  );
}
