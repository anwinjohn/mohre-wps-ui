import {
  UsersRound,
  ShieldCheck,
  FileCheck2,
  House,
  Landmark,
  Handshake,
  ScanFace,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type ServiceItem = {
  icon: LucideIcon;
  title: React.ReactNode;
};

export const services: ServiceItem[] = [
  {
    icon: UsersRound,
    title: (
      <>
        Employee &amp;
        <br />
        Wage Verification
      </>
    ),
  },
  {
    icon: ShieldCheck,
    title: (
      <>
        Employer WPS
        <br />
        Status Checks
      </>
    ),
  },
  {
    icon: FileCheck2,
    title: (
      <>
        Establishment &amp;
        <br />
        Workforce Data
      </>
    ),
  },
  {
    icon: House,
    title: (
      <>
        Domestic Worker
        <br />
        Wage &amp; Payment
        <br className="desktop-break" /> Integrations
      </>
    ),
  },
  {
    icon: ScanFace,
    title: (
      <>
        EFR Integrated
        <br />
        for better Security
      </>
    ),
  },
];

export const trust = [
  {
    icon: ShieldCheck,
    text: (
      <>
        Secure &amp; Compliant
        <br />
        with UAE Regulations
      </>
    ),
  },
  {
    icon: Landmark,
    text: (
      <>
        Integrated with
        <br />
        MoHRE &amp; WPS Systems
      </>
    ),
  },
  {
    icon: Handshake,
    text: (
      <>
        Supporting a Compliant
        <br />
        and Transparent Workforce
      </>
    ),
  },
];
