import type { BadgeTone } from '../../components/ui';
import type { CompanyStatus, CompanyType } from '../../lib/api/contracts';
import type { Dictionary } from '../../messages';

export function companyTypeLabel(dict: Dictionary, type: CompanyType): string {
  switch (type) {
    case 'store':
      return dict.companies.typeStore;
    case 'dealer':
      return dict.companies.typeDealer;
    case 'distributor':
      return dict.companies.typeDistributor;
  }
}

export function companyTypeTone(type: CompanyType): BadgeTone {
  switch (type) {
    case 'store':
      return 'success';
    case 'dealer':
      return 'copper';
    case 'distributor':
      return 'neutral';
  }
}

export function companyStatusLabel(dict: Dictionary, status: CompanyStatus): string {
  switch (status) {
    case 'pending':
      return dict.companies.statusPending;
    case 'verified':
      return dict.companies.statusVerified;
    case 'rejected':
      return dict.companies.statusRejected;
    case 'suspended':
      return dict.companies.statusSuspended;
    case 'inactive':
      return dict.companies.statusInactive;
  }
}

export function companyStatusTone(status: CompanyStatus): BadgeTone {
  switch (status) {
    case 'verified':
      return 'success';
    case 'pending':
      return 'warning';
    case 'rejected':
    case 'suspended':
      return 'danger';
    case 'inactive':
      return 'neutral';
  }
}

export function companyStatusBlockReason(dict: Dictionary, status: CompanyStatus): string | null {
  switch (status) {
    case 'rejected':
      return dict.companies.rejectedNotice;
    case 'suspended':
      return dict.companies.suspendedNotice;
    case 'inactive':
      return dict.companies.inactiveNotice;
    case 'pending':
    case 'verified':
      return null;
  }
}
