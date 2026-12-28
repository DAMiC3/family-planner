import { FamilyProvider } from "@/components/family-provider";
import { LocationProvider } from "@/components/location-provider";
import { AppChrome } from "@/components/nav";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <FamilyProvider>
        <LocationProvider>
          <AppChrome>{children}</AppChrome>
        </LocationProvider>
      </FamilyProvider>
    </div>
  );
}
