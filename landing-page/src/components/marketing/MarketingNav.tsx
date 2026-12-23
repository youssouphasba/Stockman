import { SiteHeader } from '../SiteChrome';

type MarketingNavProps = {
  active?: 'home' | 'enterprise' | 'business-types' | 'demo';
};

export default function MarketingNav(_props: MarketingNavProps) {
  return <SiteHeader />;
}
