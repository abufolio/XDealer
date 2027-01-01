'use client';

import { Alert } from '../../components/ui';
import { useLocale } from '../../providers/LocaleProvider';
import { AdminIcon, type AdminIconName } from './icons';
import { AdminPageHeader } from './AdminPageHeader';
import { useAdminProfileContext } from './AdminProfileContext';

interface CapabilityItem {
  readonly id: string;
  readonly icon: AdminIconName;
  readonly title: string;
  readonly description: string;
}

export function AdminHomePage() {
  const { dict } = useLocale();
  const profile = useAdminProfileContext();

  const capabilities: CapabilityItem[] = [];
  if (profile.canReadDealers) {
    capabilities.push({
      id: 'dealer:read',
      icon: 'read',
      title: dict.admin.capabilityReadTitle,
      description: dict.admin.capabilityReadDescription,
    });
  }
  if (profile.canModerateDealers) {
    capabilities.push({
      id: 'dealer:moderate',
      icon: 'moderate',
      title: dict.admin.capabilityModerateTitle,
      description: dict.admin.capabilityModerateDescription,
    });
  }

  const moderateOnly = profile.canModerateDealers && !profile.canReadDealers;

  return (
    <div className="admin-page">
      <AdminPageHeader
        title={dict.admin.overviewTitle}
        description={dict.admin.overviewDescription}
      />

      {moderateOnly && (
        <Alert
          tone="warning"
          title={dict.admin.moderateOnlyTitle}
          className="admin-restricted-note"
        >
          <p>{dict.admin.moderateOnlyDescription}</p>
        </Alert>
      )}

      <section className="admin-panel" aria-labelledby="admin-capabilities-title">
        <div className="admin-panel-header">
          <h2 id="admin-capabilities-title" className="admin-panel-title">
            {dict.admin.capabilitiesTitle}
          </h2>
          <p className="admin-panel-description">{dict.admin.capabilitiesDescription}</p>
        </div>
        <ul className="admin-capability-list">
          {capabilities.map((capability) => (
            <li key={capability.id} className="admin-capability-item">
              <span className="admin-capability-icon" aria-hidden="true">
                <AdminIcon name={capability.icon} size={21} />
              </span>
              <div className="admin-capability-copy">
                <div className="admin-capability-head">
                  <h3 className="admin-capability-title">{capability.title}</h3>
                  <span className="admin-capability-status">
                    <AdminIcon name="check" size={14} />
                    {dict.admin.capabilityGranted}
                  </span>
                </div>
                <p className="admin-capability-description">{capability.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
