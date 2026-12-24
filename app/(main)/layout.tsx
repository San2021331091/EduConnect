import NavigationSidebar from "@/components/navigation/navigation-sidebar";

const MainLayout = async ({ children }: { children: React.ReactNode }) => {
  return (
    <div className="h-dvh overflow-hidden">
      {/* Server rail: narrow on phones, full width from tablet up */}
      <div className="fixed inset-y-0 left-0 z-30 flex h-full w-16 flex-col sm:w-18">
        <NavigationSidebar />
      </div>
      <main className="h-full min-w-0 pl-16 sm:pl-18">{children}</main>
    </div>
  );
};

export default MainLayout;
