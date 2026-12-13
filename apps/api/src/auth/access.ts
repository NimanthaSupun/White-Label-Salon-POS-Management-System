import { SetMetadata } from '@nestjs/common';
import { SalonRole } from '../generated/prisma/client';

export const publicRouteKey = Symbol('PublicRoute');
export const requiredCapabilityKey = Symbol('RequiredCapability');

export type Capability =
  | 'session:read'
  | 'session:revoke-own'
  | 'settings:write'
  | 'staff:manage'
  | 'customers:manage'
  | 'customers:archive'
  | 'catalog:read'
  | 'catalog:manage';

const sessionCapabilities = ['session:read', 'session:revoke-own'] as const;
const capabilities: Readonly<Record<SalonRole, readonly Capability[]>> = {
  OWNER: [
    ...sessionCapabilities,
    'settings:write',
    'staff:manage',
    'customers:manage',
    'customers:archive',
    'catalog:read',
    'catalog:manage',
  ],
  MANAGER: [...sessionCapabilities, 'customers:manage', 'catalog:read'],
  RECEPTIONIST: [...sessionCapabilities, 'customers:manage', 'catalog:read'],
  STYLIST: sessionCapabilities,
};

export const Public = () => SetMetadata(publicRouteKey, true);
export const RequireCapability = (capability: Capability) =>
  SetMetadata(requiredCapabilityKey, capability);

export function hasCapability(
  role: SalonRole,
  capability: Capability,
): boolean {
  return capabilitiesFor(role).includes(capability);
}

export function capabilitiesFor(role: SalonRole): readonly Capability[] {
  return capabilities[role];
}
