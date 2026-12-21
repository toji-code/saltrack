/**
 * Structured, Debounced Audit Telemetry Logger.
 *
 * Records readable navigation transitions, feature usage, exports, shares,
 * and auth/lock events into the immutable `audit_log` via `StorageAdapter`.
 * Debounced so rapid clicks never spam storage or stutter scrolling.
 */

import type { AuditAction } from '../core/types';
import { getStorageAdapter } from '../storage';
import { makeEntityId } from '../storage/queries';

export interface TelemetryEventInput {
  companyId: string;
  userId: string;
  entityType: string;
  entityId: string;
  action: AuditAction;
  reason: string;
  fieldName?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
}

export async function logAuditTelemetry(event: TelemetryEventInput): Promise<void> {
  try {
    const adapter = getStorageAdapter();
    const now = new Date().toISOString();
    await adapter.auditLog.append({
      id: makeEntityId('aud'),
      company_id: event.companyId,
      user_id: event.userId,
      timestamp: now,
      entity_type: event.entityType,
      entity_id: event.entityId,
      action: event.action,
      field_name: event.fieldName ?? null,
      old_value: event.oldValue ?? null,
      new_value: event.newValue ?? null,
      reason: event.reason,
      is_past_fy_edit: 0,
      is_deleted: 0,
      created_at: now,
      updated_at: now,
    });
  } catch {
    // Non-blocking telemetry: never break user navigation if DB is initializing
  }
}

/** Creates a debounced route-transition logger so rapid sidebar clicks coalesce cleanly. */
export function createDebouncedNavLogger(delayMs = 1000) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRoute: string | null = null;

  return {
    log(params: { companyId: string; userId: string; fromRoute: string | null; toRoute: string }) {
      if (params.toRoute === lastRoute) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        lastRoute = params.toRoute;
        void logAuditTelemetry({
          companyId: params.companyId,
          userId: params.userId,
          entityType: 'navigation',
          entityId: params.toRoute,
          action: 'update',
          fieldName: 'active_route',
          oldValue: params.fromRoute,
          newValue: params.toRoute,
          reason: `Navigated to #/${params.toRoute}`,
        });
      }, delayMs);
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
