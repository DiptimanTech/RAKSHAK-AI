import {
  Bot, BriefcaseBusiness, FileCheck2, FileSearch, Globe2, LayoutDashboard, LifeBuoy,
  MapPinned, Network, QrCode, Shield, ShieldAlert, Siren, UsersRound, type LucideIcon,
} from "lucide-react";

export type NavItem = { name: string; href: string; icon: LucideIcon };
export const navigation: { label: string; items: NavItem[] }[] = [
  { label: "WORKSPACE", items: [{ name: "Overview", href: "/dashboard", icon: LayoutDashboard }] },
  { label: "PROTECTION", items: [
    { name: "Threat scan", href: "/dashboard/scan", icon: FileSearch },
    { name: "QR scanner", href: "/dashboard/qr", icon: QrCode },
    { name: "IP validation", href: "/dashboard/ip", icon: Network },
    { name: "File validation", href: "/dashboard/files", icon: FileCheck2 },
    { name: "Protection summary", href: "/dashboard/protection", icon: ShieldAlert },
  ] },
  { label: "INTELLIGENCE", items: [
    { name: "Threat news", href: "/dashboard/news", icon: Globe2 },
    { name: "Threat heatmap", href: "/dashboard/heatmap", icon: MapPinned },
    { name: "Threat intelligence", href: "/dashboard/threats", icon: ShieldAlert },
    { name: "AI support assistant", href: "/dashboard/chatbot", icon: Bot },
  ] },
  { label: "SAFETY & SUPPORT", items: [
    { name: "Family safety", href: "/dashboard/family", icon: UsersRound },
    { name: "SOS alerts", href: "/dashboard/sos", icon: Siren },
    { name: "Police help", href: "/dashboard/police", icon: Shield },
    { name: "Organization", href: "/dashboard/organization", icon: BriefcaseBusiness },
    { name: "Support center", href: "/dashboard/support", icon: LifeBuoy },
  ] },
];
