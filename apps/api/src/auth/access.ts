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
  | 'catalog:manage'
  | 'suppliers:read'
  | 'suppliers:manage'
  | 'inventory:read'
  | 'inventory:receive'
  | 'checkout:draft'
  | 'checkout:post'
  | 'checkout:discount'
  | 'checkout:price-history'
  | 'checkout:reverse'
  | 'inventory:valuation'
  | 'commissions:manage'
  | 'finance:manage'
  | 'commissions:own'
  | 'appointments:availability'
  | 'appointments:create'
  | 'appointments:read'
  | 'appointments:read-own'
  | 'appointments:update-status'
  | 'appointments:reschedule'
  | 'appointments:cancel';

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
    'suppliers:read',
    'suppliers:manage',
    'inventory:read',
    'inventory:receive',
    'checkout:draft',
    'checkout:post',
    'checkout:discount',
    'checkout:price-history',
    'checkout:reverse',
    'inventory:valuation',
    'commissions:manage',
    'finance:manage',
    'appointments:availability',
    'appointments:create',
    'appointments:read',
    'appointments:update-status',
    'appointments:reschedule',
    'appointments:cancel',
  ],
  MANAGER: [
    ...sessionCapabilities,
    'customers:manage',
    'catalog:read',
    'suppliers:read',
    'inventory:read',
    'inventory:receive',
    'checkout:draft',
    'checkout:post',
    'appointments:availability',
    'appointments:create',
    'appointments:read',
    'appointments:update-status',
    'appointments:reschedule',
  ],
  RECEPTIONIST: [
    ...sessionCapabilities,
    'customers:manage',
    'catalog:read',
    'suppliers:read',
    'inventory:read',
    'inventory:receive',
    'checkout:draft',
    'checkout:post',
    'appointments:availability',
    'appointments:create',
    'appointments:read',
    'appointments:update-status',
    'appointments:reschedule',
  ],
  STYLIST: [...sessionCapabilities, 'appointments:read-own', 'commissions:own'],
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
