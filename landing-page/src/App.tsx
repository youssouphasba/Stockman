import { useTranslation } from 'react-i18next';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { Analytics as VercelAnalytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import FeaturePage from './FeaturePage';
import TermsOfService from './TermsOfService';
import PrivacyPolicy from './PrivacyPolicy';
import HelpCenter from './HelpCenter';
import Blog from './Blog';
import BlogPost from './BlogPost';
import About from './About';
import DeleteAccount from './DeleteAccount';
import AppDownload from './AppDownload';
import EnterprisePage from './EnterprisePage';
import BusinessTypesPage from './BusinessTypesPage';
import DemoSelectorPage from './DemoSelectorPage';
import SupplierInvite from './SupplierInvite';
import NewLanding from './NewLanding';
import SenegalPosPage from './SenegalPosPage';

import CookieBanner from './components/CookieBanner';
import WhatsAppButton from './components/WhatsAppButton';
import Analytics from './components/Analytics';
import AdminLeads from './components/AdminLeads';
import './App.css';
import './NewLanding.css';


function App() {
  const { i18n } = useTranslation();
  return (
    <HelmetProvider>
      <div dir={i18n.language === 'ar' ? 'rtl' : 'ltr'}>
        <Router>
          <Analytics />
          <VercelAnalytics />
          <SpeedInsights />
          <CookieBanner />
          <WhatsAppButton />

          <Routes>
            <Route path="/" element={<NewLanding />} />
            <Route path="/fonctionnalites" element={<NewLanding page="features" />} />
            <Route path="/site-gratuit" element={<NewLanding page="site" />} />
            <Route path="/domaines" element={<NewLanding page="domains" />} />
            <Route path="/demo" element={<DemoSelectorPage />} />
            <Route path="/enterprise" element={<EnterprisePage />} />
            <Route path="/business-types" element={<BusinessTypesPage />} />
            <Route path="/admin-leads" element={<AdminLeads />} />
            <Route path="/about" element={<About />} />
            <Route path="/terms" element={<TermsOfService />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/help" element={<HelpCenter />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            <Route path="/delete-account" element={<DeleteAccount />} />
            <Route path="/invite/supplier" element={<SupplierInvite />} />
            <Route path="/app" element={<AppDownload />} />
            <Route path="/logiciel-de-caisse-senegal" element={<SenegalPosPage />} />
            <Route
              path="/dashboard"
              element={<FeaturePage featureKey="dashboard" icon="Dashboard" galleryKeys={["kpi", "stats", "charts", "analysis", "history"]} />}
            />
            <Route
              path="/products"
              element={<FeaturePage featureKey="products" icon="Produits" screenshot="/assets/screenshots/products-list.jpg" galleryKeys={["list", "create", "variants", "thresholds"]} />}
            />
            <Route
              path="/pos"
              element={<FeaturePage featureKey="pos" icon="POS" screenshot="/assets/screenshots/pos-overview.jpg" galleryKeys={["sale", "receipt"]} />}
            />
            <Route
              path="/suppliers"
              element={<FeaturePage featureKey="suppliers" icon="Fournisseurs" screenshot="/assets/screenshots/suppliers-marketplace.jpg" galleryKeys={["marketplace", "catalog", "order"]} />}
            />
            <Route
              path="/orders"
              element={<FeaturePage featureKey="orders" icon="Commandes" screenshot="/assets/screenshots/orders-tracking.jpg" galleryKeys={["tracking"]} />}
            />
            <Route
              path="/accounting"
              element={<FeaturePage featureKey="accounting" icon="Comptabilite" screenshot="/assets/screenshots/accounting-overview.jpg" galleryKeys={["overview", "expenses", "reports"]} />}
            />
            <Route
              path="/clients"
              element={<FeaturePage featureKey="clients" icon="Clients" screenshot="/assets/screenshots/clients-details.jpg" galleryKeys={["details", "campaigns"]} />}
            />
            <Route
              path="/settings"
              element={<FeaturePage featureKey="settings" icon="Reglages" screenshot="/assets/screenshots/settings-support-security.jpg" galleryKeys={["team", "notifications", "security", "guide"]} />}
            />
            <Route path="*" element={<NewLanding page="not-found" />} />
          </Routes>
        </Router>
      </div>
    </HelmetProvider>
  );
}

export default App;
