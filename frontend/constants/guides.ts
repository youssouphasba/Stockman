import { GuideStep } from "../components/ScreenGuide";

export const GUIDES: Record<string, { title: string; steps: GuideStep[] }> = {
    dashboard: {
        title: 'guide_content.dashboard.title',
        steps: [
            {
                icon: "storefront-outline",
                title: 'guide_content.dashboard.s1.t',
                description: 'guide_content.dashboard.s1.d'
            },
            {
                icon: "trending-up-outline",
                title: 'guide_content.dashboard.s2.t',
                description: 'guide_content.dashboard.s2.d'
            },
            {
                icon: "options-outline",
                title: 'guide_content.dashboard.s3.t',
                description: 'guide_content.dashboard.s3.d'
            },
            {
                icon: "swap-horizontal-outline",
                title: 'guide_content.dashboard.s4.t',
                description: 'guide_content.dashboard.s4.d'
            },
            {
                icon: "layers-outline",
                title: 'guide_content.dashboard.s5.t',
                description: 'guide_content.dashboard.s5.d'
            },
            {
                icon: "pie-chart-outline",
                title: 'guide_content.dashboard.s6.t',
                description: 'guide_content.dashboard.s6.d'
            },
            {
                icon: "alert-circle-outline",
                title: 'guide_content.dashboard.s7.t',
                description: 'guide_content.dashboard.s7.d'
            },
            {
                icon: "repeat-outline",
                title: 'guide_content.dashboard.s8.t',
                description: 'guide_content.dashboard.s8.d'
            },
            {
                icon: "bar-chart-outline",
                title: 'guide_content.dashboard.s9.t',
                description: 'guide_content.dashboard.s9.d'
            },
            {
                icon: "share-outline",
                title: 'guide_content.dashboard.s10.t',
                description: 'guide_content.dashboard.s10.d'
            },
            {
                icon: "megaphone-outline",
                title: 'guide_content.dashboard.s11.t',
                description: 'guide_content.dashboard.s11.d'
            }
        ]
    },
    products: {
        title: 'guide_content.products.title',
        steps: [
            {
                icon: "search-outline",
                title: 'guide_content.products.s1.t',
                description: 'guide_content.products.s1.d'
            },
            {
                icon: "pricetag-outline",
                title: 'guide_content.products.s2.t',
                description: 'guide_content.products.s2.d'
            },
            {
                icon: "settings-outline",
                title: 'guide_content.products.s3.t',
                description: 'guide_content.products.s3.d'
            },
            {
                icon: "add-circle-outline",
                title: 'guide_content.products.s4.t',
                description: 'guide_content.products.s4.d'
            },
            {
                icon: "swap-horizontal-outline",
                title: 'guide_content.products.s5.t',
                description: 'guide_content.products.s5.d'
            },
            {
                icon: "create-outline",
                title: 'guide_content.products.s6.t',
                description: 'guide_content.products.s6.d'
            },
            {
                icon: "link-outline",
                title: 'guide_content.products.s7.t',
                description: 'guide_content.products.s7.d'
            },
            {
                icon: "swap-vertical-outline",
                title: 'guide_content.products.s8.t',
                description: 'guide_content.products.s8.d'
            },
            {
                icon: "cloud-upload-outline",
                title: 'guide_content.products.s9.t',
                description: 'guide_content.products.s9.d'
            },
            {
                icon: "scan-outline",
                title: 'guide_content.products.s10.t',
                description: 'guide_content.products.s10.d'
            },
            {
                icon: "time-outline",
                title: 'guide_content.products.s11.t',
                description: 'guide_content.products.s11.d'
            },
            {
                icon: "location-outline",
                title: 'guide_content.products.s12.t',
                description: 'guide_content.products.s12.d'
            },
            {
                icon: "download-outline",
                title: 'guide_content.products.s13.t',
                description: 'guide_content.products.s13.d'
            },
            {
                icon: "checkbox-outline",
                title: 'guide_content.products.s14.t',
                description: 'guide_content.products.s14.d'
            }
        ]
    },
    locations: {
        title: 'guide_content.locations.title',
        steps: [
            {
                icon: "map-outline",
                title: 'guide_content.locations.s1.t',
                description: 'guide_content.locations.s1.d'
            },
            {
                icon: "albums-outline",
                title: 'guide_content.locations.s2.t',
                description: 'guide_content.locations.s2.d'
            },
            {
                icon: "layers-outline",
                title: 'guide_content.locations.s3.t',
                description: 'guide_content.locations.s3.d'
            },
            {
                icon: "list-outline",
                title: 'guide_content.locations.s4.t',
                description: 'guide_content.locations.s4.d'
            },
            {
                icon: "eye-outline",
                title: 'guide_content.locations.s5.t',
                description: 'guide_content.locations.s5.d'
            },
            {
                icon: "cube-outline",
                title: 'guide_content.locations.s6.t',
                description: 'guide_content.locations.s6.d'
            },
            {
                icon: "swap-horizontal-outline",
                title: 'guide_content.locations.s7.t',
                description: 'guide_content.locations.s7.d'
            }
        ]
    },
    pos: {
        title: 'guide_content.pos.title',
        steps: [
            {
                icon: "barcode-outline",
                title: 'guide_content.pos.s1.t',
                description: 'guide_content.pos.s1.d'
            },
            {
                icon: "cart-outline",
                title: 'guide_content.pos.s2.t',
                description: 'guide_content.pos.s2.d'
            },
            {
                icon: "layers-outline",
                title: 'guide_content.pos.s3.t',
                description: 'guide_content.pos.s3.d'
            },
            {
                icon: "pricetag-outline",
                title: 'guide_content.pos.s4.t',
                description: 'guide_content.pos.s4.d'
            },
            {
                icon: "person-add-outline",
                title: 'guide_content.pos.s5.t',
                description: 'guide_content.pos.s5.d'
            },
            {
                icon: "cash-outline",
                title: 'guide_content.pos.s6.t',
                description: 'guide_content.pos.s6.d'
            },
            {
                icon: "calculator-outline",
                title: 'guide_content.pos.s7.t',
                description: 'guide_content.pos.s7.d'
            },
            {
                icon: "receipt-outline",
                title: 'guide_content.pos.s8.t',
                description: 'guide_content.pos.s8.d'
            }
        ]
    },
    accounting: {
        title: 'guide_content.accounting.title',
        steps: [
            {
                icon: "calendar-outline",
                title: 'guide_content.accounting.s1.t',
                description: 'guide_content.accounting.s1.d'
            },
            {
                icon: "information-circle-outline",
                title: 'guide_content.accounting.s2.t',
                description: 'guide_content.accounting.s2.d'
            },
            {
                icon: "wallet-outline",
                title: 'guide_content.accounting.s3.t',
                description: 'guide_content.accounting.s3.d'
            },
            {
                icon: "document-text-outline",
                title: 'guide_content.accounting.s4.t',
                description: 'guide_content.accounting.s4.d'
            },
            {
                icon: "pie-chart-outline",
                title: 'guide_content.accounting.s5.t',
                description: 'guide_content.accounting.s5.d'
            },
            {
                icon: "albums-outline",
                title: 'guide_content.accounting.s6.t',
                description: 'guide_content.accounting.s6.d'
            },
            {
                icon: "trophy-outline",
                title: 'guide_content.accounting.s7.t',
                description: 'guide_content.accounting.s7.d'
            },
            {
                icon: "download-outline",
                title: 'guide_content.accounting.s8.t',
                description: 'guide_content.accounting.s8.d'
            }
        ]
    },
    crm: {
        title: 'guide_content.crm.title',
        steps: [
            {
                icon: "people",
                title: 'guide_content.crm.s1.t',
                description: 'guide_content.crm.s1.d'
            },
            {
                icon: "shield-outline",
                title: 'guide_content.crm.s2.t',
                description: 'guide_content.crm.s2.d'
            },
            {
                icon: "card-outline",
                title: 'guide_content.crm.s3.t',
                description: 'guide_content.crm.s3.d'
            },
            {
                icon: "megaphone",
                title: 'guide_content.crm.s4.t',
                description: 'guide_content.crm.s4.d'
            },
            {
                icon: "gift",
                title: 'guide_content.crm.s5.t',
                description: 'guide_content.crm.s5.d'
            },
            {
                icon: "call-outline",
                title: 'guide_content.crm.s6.t',
                description: 'guide_content.crm.s6.d'
            },
            {
                icon: "document-text-outline",
                title: 'guide_content.crm.s7.t',
                description: 'guide_content.crm.s7.d'
            },
            {
                icon: "download-outline",
                title: 'guide_content.crm.s8.t',
                description: 'guide_content.crm.s8.d'
            }
        ]
    },
    suppliers: {
        title: 'guide_content.suppliers.title',
        steps: [
            {
                icon: "people-outline",
                title: 'guide_content.suppliers.s1.t',
                description: 'guide_content.suppliers.s1.d'
            },
            {
                icon: "globe-outline",
                title: 'guide_content.suppliers.s2.t',
                description: 'guide_content.suppliers.s2.d'
            },
            {
                icon: "link-outline",
                title: 'guide_content.suppliers.s3.t',
                description: 'guide_content.suppliers.s3.d'
            },
            {
                icon: "cart-outline",
                title: 'guide_content.suppliers.s4.t',
                description: 'guide_content.suppliers.s4.d'
            },
            {
                icon: "sparkles-outline",
                title: 'guide_content.suppliers.s5.t',
                description: 'guide_content.suppliers.s5.d'
            },
            {
                icon: "document-text-outline",
                title: 'guide_content.suppliers.s6.t',
                description: 'guide_content.suppliers.s6.d'
            },
            {
                icon: "cash-outline",
                title: 'guide_content.suppliers.s7.t',
                description: 'guide_content.suppliers.s7.d'
            },
            {
                icon: "checkmark-done-outline",
                title: 'guide_content.suppliers.s8.t',
                description: 'guide_content.suppliers.s8.d'
            }
        ]
    },
    onlineOrders: {
        title: 'guide_content.onlineOrders.title',
        steps: [
            {
                icon: "globe-outline",
                title: 'guide_content.onlineOrders.s1.t',
                description: 'guide_content.onlineOrders.s1.d'
            },
            {
                icon: "checkmark-circle-outline",
                title: 'guide_content.onlineOrders.s2.t',
                description: 'guide_content.onlineOrders.s2.d'
            },
            {
                icon: "cash-outline",
                title: 'guide_content.onlineOrders.s3.t',
                description: 'guide_content.onlineOrders.s3.d'
            }
        ]
    },
    orders: {
        title: 'guide_content.orders.title',
        steps: [
            {
                icon: "people-outline",
                title: 'guide_content.orders.s1.t',
                description: 'guide_content.orders.s1.d'
            },
            {
                icon: "search-outline",
                title: 'guide_content.orders.s2.t',
                description: 'guide_content.orders.s2.d'
            },
            {
                icon: "add-circle",
                title: 'guide_content.orders.s3.t',
                description: 'guide_content.orders.s3.d'
            },
            {
                icon: "time",
                title: 'guide_content.orders.s4.t',
                description: 'guide_content.orders.s4.d'
            },
            {
                icon: "checkbox",
                title: 'guide_content.orders.s5.t',
                description: 'guide_content.orders.s5.d'
            },
            {
                icon: "arrow-undo-outline",
                title: 'guide_content.orders.s6.t',
                description: 'guide_content.orders.s6.d'
            },
            {
                icon: "camera-outline",
                title: 'guide_content.orders.s7.t',
                description: 'guide_content.orders.s7.d'
            }
        ]
    },
    alerts: {
        title: 'guide_content.alerts.title',
        steps: [
            {
                icon: "color-palette-outline",
                title: 'guide_content.alerts.s1.t',
                description: 'guide_content.alerts.s1.d'
            },
            {
                icon: "sparkles-outline",
                title: 'guide_content.alerts.s2.t',
                description: 'guide_content.alerts.s2.d'
            },
            {
                icon: "options",
                title: 'guide_content.alerts.s3.t',
                description: 'guide_content.alerts.s3.d'
            },
            {
                icon: "notifications",
                title: 'guide_content.alerts.s4.t',
                description: 'guide_content.alerts.s4.d'
            },
            {
                icon: "checkmark-done",
                title: 'guide_content.alerts.s5.t',
                description: 'guide_content.alerts.s5.d'
            }
        ]
    },
    activity: {
        title: 'guide_content.activity.title',
        steps: [
            {
                icon: "time-outline",
                title: 'guide_content.activity.s1.t',
                description: 'guide_content.activity.s1.d'
            },
            {
                icon: "filter-outline",
                title: 'guide_content.activity.s2.t',
                description: 'guide_content.activity.s2.d'
            },
            {
                icon: "people-outline",
                title: 'guide_content.activity.s3.t',
                description: 'guide_content.activity.s3.d'
            },
            {
                icon: "business-outline",
                title: 'guide_content.activity.s4.t',
                description: 'guide_content.activity.s4.d'
            },
            {
                icon: "download-outline",
                title: 'guide_content.activity.s5.t',
                description: 'guide_content.activity.s5.d'
            },
            {
                icon: "refresh-outline",
                title: 'guide_content.activity.s6.t',
                description: 'guide_content.activity.s6.d'
            }
        ]
    },
    users: {
        title: 'guide_content.users.title',
        steps: [
            {
                icon: "person-add-outline",
                title: 'guide_content.users.s1.t',
                description: 'guide_content.users.s1.d'
            },
            {
                icon: "shield-checkmark-outline",
                title: 'guide_content.users.s2.t',
                description: 'guide_content.users.s2.d'
            },
            {
                icon: "briefcase-outline",
                title: 'guide_content.users.s3.t',
                description: 'guide_content.users.s3.d'
            },
            {
                icon: "business-outline",
                title: 'guide_content.users.s4.t',
                description: 'guide_content.users.s4.d'
            },
            {
                icon: "share-social-outline",
                title: 'guide_content.users.s5.t',
                description: 'guide_content.users.s5.d'
            },
            {
                icon: "briefcase-outline",
                title: 'guide_content.users.s6.t',
                description: 'guide_content.users.s6.d'
            },
            {
                icon: "trash-outline",
                title: 'guide_content.users.s7.t',
                description: 'guide_content.users.s7.d'
            }
        ]
    },
    ecommerce: {
        title: 'guide_content.ecommerce.title',
        steps: [
            { icon: "receipt-outline", title: "screen_guide.ecommerce.orders_title", description: "screen_guide.ecommerce.orders_description" },
            { icon: "wallet-outline", title: "screen_guide.ecommerce.payment_title", description: "screen_guide.ecommerce.payment_description" },
            { icon: "phone-portrait-outline", title: "screen_guide.ecommerce.mobile_money_title", description: "screen_guide.ecommerce.mobile_money_description", requires: "ecommerce_mobile_money_available" },
            { icon: "card-outline", title: "screen_guide.ecommerce.stripe_title", description: "screen_guide.ecommerce.stripe_description", requires: "ecommerce_stripe_connect_eligible" },
            { icon: "checkmark-circle-outline", title: "screen_guide.ecommerce.delivery_title", description: "screen_guide.ecommerce.delivery_description" },
            { icon: "stats-chart-outline", title: "screen_guide.ecommerce.stats_title", description: "screen_guide.ecommerce.stats_description" },
            { icon: "settings-outline", title: "screen_guide.ecommerce.site_title", description: "screen_guide.ecommerce.site_description" },
            { icon: "bicycle-outline", title: "screen_guide.ecommerce.denkma_title", description: "screen_guide.ecommerce.denkma_description", requires: "ecommerce_denkma_available" },
            { icon: "cube-outline", title: "screen_guide.ecommerce.boxtal_title", description: "screen_guide.ecommerce.boxtal_description", requires: "ecommerce_boxtal_available" },
        ]
    },
    mobileSettings: {
        title: 'guide_content.mobileSettings.title',
        steps: [
            { icon: "globe-outline", title: 'guide_content.mobileSettings.s1.t', description: 'guide_content.mobileSettings.s1.d' },
            { icon: "globe-outline", title: 'guide_content.mobileSettings.s2.t', description: 'guide_content.mobileSettings.s2.d' },
            { icon: "storefront-outline", title: 'guide_content.mobileSettings.s3.t', description: 'guide_content.mobileSettings.s3.d' },
            { icon: "help-circle-outline", title: 'guide_content.mobileSettings.s4.t', description: 'guide_content.mobileSettings.s4.d' },
            { icon: "person-outline", title: 'guide_content.mobileSettings.s5.t', description: 'guide_content.mobileSettings.s5.d' },
            { icon: "notifications-outline", title: 'guide_content.mobileSettings.s6.t', description: 'guide_content.mobileSettings.s6.d' },
            { icon: "card-outline", title: 'guide_content.mobileSettings.s7.t', description: 'guide_content.mobileSettings.s7.d' },
            { icon: "information-circle-outline", title: 'guide_content.mobileSettings.s8.t', description: 'guide_content.mobileSettings.s8.d' },
        ]
    },
    settings: {
        title: 'guide_content.settings.title',
        steps: [
            { icon: "globe-outline", title: 'guide_content.settings.s1.t', description: 'guide_content.settings.s1.d' },
            { icon: "globe-outline", title: 'guide_content.settings.s2.t', description: 'guide_content.settings.s2.d' },
            { icon: "color-palette-outline", title: 'guide_content.settings.s3.t', description: 'guide_content.settings.s3.d' },
            {
                icon: "help-circle-outline",
                title: 'guide_content.settings.s4.t',
                description: 'guide_content.settings.s4.d'
            },
            {
                icon: "person-outline",
                title: 'guide_content.settings.s5.t',
                description: 'guide_content.settings.s5.d'
            },
            {
                icon: "language-outline",
                title: 'guide_content.settings.s6.t',
                description: 'guide_content.settings.s6.d'
            },
            {
                icon: "swap-horizontal-outline",
                title: 'guide_content.settings.s7.t',
                description: 'guide_content.settings.s7.d'
            },
            {
                icon: "storefront-outline",
                title: 'guide_content.settings.s8.t',
                description: 'guide_content.settings.s8.d'
            },
            {
                icon: "notifications-outline",
                title: 'guide_content.settings.s9.t',
                description: 'guide_content.settings.s9.d'
            },
            {
                icon: "lock-closed-outline",
                title: 'guide_content.settings.s10.t',
                description: 'guide_content.settings.s10.d'
            },
            {
                icon: "checkmark-circle-outline",
                title: 'guide_content.settings.s11.t',
                description: 'guide_content.settings.s11.d'
            }
        ]
    },
    planner: {
        title: 'guide_content.planner.title',
        steps: [
            {
                icon: "alarm-outline",
                title: 'guide_content.planner.s1.t',
                description: 'guide_content.planner.s1.d'
            },
            {
                icon: "calendar-number-outline",
                title: 'guide_content.planner.s2.t',
                description: 'guide_content.planner.s2.d'
            },
            {
                icon: "document-text-outline",
                title: 'guide_content.planner.s3.t',
                description: 'guide_content.planner.s3.d'
            },
            {
                icon: "time-outline",
                title: 'guide_content.planner.s4.t',
                description: 'guide_content.planner.s4.d'
            },
            {
                icon: "checkmark-done-outline",
                title: 'guide_content.planner.s5.t',
                description: 'guide_content.planner.s5.d'
            }
        ]
    },
    subscription: {
        title: 'guide_content.subscription.title',
        steps: [
            {
                icon: "diamond-outline",
                title: 'guide_content.subscription.s1.t',
                description: 'guide_content.subscription.s1.d'
            },
            {
                icon: "card-outline",
                title: 'guide_content.subscription.s2.t',
                description: 'guide_content.subscription.s2.d'
            },
            {
                icon: "open-outline",
                title: 'guide_content.subscription.s3.t',
                description: 'guide_content.subscription.s3.d'
            },
            {
                icon: "phone-portrait-outline",
                title: 'guide_content.subscription.s4.t',
                description: 'guide_content.subscription.s4.d'
            },
              {
                  icon: "refresh-outline",
                  title: 'guide_content.subscription.s5.t',
                  description: 'guide_content.subscription.s5.d'
              },
            {
                icon: "mail-outline",
                title: 'guide_content.subscription.s6.t',
                description: 'guide_content.subscription.s6.d'
            },
            {
                icon: "shield-checkmark-outline",
                title: 'guide_content.subscription.s7.t',
                description: 'guide_content.subscription.s7.d'
            },
            {
                icon: "sparkles-outline",
                title: 'guide_content.subscription.s8.t',
                description: 'guide_content.subscription.s8.d'
            }
        ]
    },
    // ============ RESTAURANT ============
    restaurantDashboard: {
        title: 'guide_content.restaurantDashboard.title',
        steps: [
            { icon: "speedometer-outline", title: 'guide_content.restaurantDashboard.s1.t', description: 'guide_content.restaurantDashboard.s1.d' },
            { icon: "restaurant-outline", title: 'guide_content.restaurantDashboard.s2.t', description: 'guide_content.restaurantDashboard.s2.d' },
            { icon: "bar-chart-outline", title: 'guide_content.restaurantDashboard.s3.t', description: 'guide_content.restaurantDashboard.s3.d' },
            { icon: "calendar-outline", title: 'guide_content.restaurantDashboard.s4.t', description: 'guide_content.restaurantDashboard.s4.d' }
        ]
    },
    restaurantProducts: {
        title: 'guide_content.restaurantProducts.title',
        steps: [
            { icon: "book-outline", title: 'guide_content.restaurantProducts.s1.t', description: 'guide_content.restaurantProducts.s1.d' },
            { icon: "flask-outline", title: 'guide_content.restaurantProducts.s2.t', description: 'guide_content.restaurantProducts.s2.d' },
            { icon: "layers-outline", title: 'guide_content.restaurantProducts.s3.t', description: 'guide_content.restaurantProducts.s3.d' },
            { icon: "time-outline", title: 'guide_content.restaurantProducts.s4.t', description: 'guide_content.restaurantProducts.s4.d' }
        ]
    },
    restaurantPos: {
        title: 'guide_content.restaurantPos.title',
        steps: [
            { icon: "restaurant-outline", title: 'guide_content.restaurantPos.s1.t', description: 'guide_content.restaurantPos.s1.d' },
            { icon: "cart-outline", title: 'guide_content.restaurantPos.s2.t', description: 'guide_content.restaurantPos.s2.d' },
            { icon: "send-outline", title: 'guide_content.restaurantPos.s3.t', description: 'guide_content.restaurantPos.s3.d' },
            { icon: "chatbubble-outline", title: 'guide_content.restaurantPos.s4.t', description: 'guide_content.restaurantPos.s4.d' },
            { icon: "cash-outline", title: 'guide_content.restaurantPos.s5.t', description: 'guide_content.restaurantPos.s5.d' }
        ]
    },
    restaurantHub: {
        title: 'guide_content.restaurantHub.title',
        steps: [
            { icon: "restaurant-outline", title: 'guide_content.restaurantHub.s1.t', description: 'guide_content.restaurantHub.s1.d' },
            { icon: "grid-outline", title: 'guide_content.restaurantHub.s2.t', description: 'guide_content.restaurantHub.s2.d' },
            { icon: "calendar-outline", title: 'guide_content.restaurantHub.s3.t', description: 'guide_content.restaurantHub.s3.d' },
            { icon: "flame-outline", title: 'guide_content.restaurantHub.s4.t', description: 'guide_content.restaurantHub.s4.d' }
        ]
    },
    restaurantTables: {
        title: 'guide_content.restaurantTables.title',
        steps: [
            { icon: "grid-outline", title: 'guide_content.restaurantTables.s1.t', description: 'guide_content.restaurantTables.s1.d' },
            { icon: "people-outline", title: 'guide_content.restaurantTables.s2.t', description: 'guide_content.restaurantTables.s2.d' },
            { icon: "add-outline", title: 'guide_content.restaurantTables.s3.t', description: 'guide_content.restaurantTables.s3.d' },
            { icon: "checkmark-done-outline", title: 'guide_content.restaurantTables.s4.t', description: 'guide_content.restaurantTables.s4.d' }
        ]
    },
    restaurantReservations: {
        title: 'guide_content.restaurantReservations.title',
        steps: [
            { icon: "calendar-outline", title: 'guide_content.restaurantReservations.s1.t', description: 'guide_content.restaurantReservations.s1.d' },
            { icon: "time-outline", title: 'guide_content.restaurantReservations.s2.t', description: 'guide_content.restaurantReservations.s2.d' },
            { icon: "swap-horizontal-outline", title: 'guide_content.restaurantReservations.s3.t', description: 'guide_content.restaurantReservations.s3.d' }
        ]
    },
    restaurantKitchen: {
        title: 'guide_content.restaurantKitchen.title',
        steps: [
            { icon: "receipt-outline", title: 'guide_content.restaurantKitchen.s1.t', description: 'guide_content.restaurantKitchen.s1.d' },
            { icon: "checkmark-circle-outline", title: 'guide_content.restaurantKitchen.s2.t', description: 'guide_content.restaurantKitchen.s2.d' },
            { icon: "walk-outline", title: 'guide_content.restaurantKitchen.s3.t', description: 'guide_content.restaurantKitchen.s3.d' },
            { icon: "refresh-outline", title: 'guide_content.restaurantKitchen.s4.t', description: 'guide_content.restaurantKitchen.s4.d' }
        ]
    },
    // ============ FOURNISSEUR ============
    supplierDashboard: {
        title: 'guide_content.supplierDashboard.title',
        steps: [
            { icon: "stats-chart-outline", title: 'guide_content.supplierDashboard.s1.t', description: 'guide_content.supplierDashboard.s1.d' },
            { icon: "star-outline", title: 'guide_content.supplierDashboard.s2.t', description: 'guide_content.supplierDashboard.s2.d' },
            { icon: "trophy-outline", title: 'guide_content.supplierDashboard.s3.t', description: 'guide_content.supplierDashboard.s3.d' },
            { icon: "people-outline", title: 'guide_content.supplierDashboard.s4.t', description: 'guide_content.supplierDashboard.s4.d' },
            { icon: "receipt-outline", title: 'guide_content.supplierDashboard.s5.t', description: 'guide_content.supplierDashboard.s5.d' }
        ]
    },
    supplierCatalog: {
        title: 'guide_content.supplierCatalog.title',
        steps: [
            { icon: "flash-outline", title: 'guide_content.supplierCatalog.s1.t', description: 'guide_content.supplierCatalog.s1.d' },
            { icon: "cloud-upload-outline", title: 'guide_content.supplierCatalog.s2.t', description: 'guide_content.supplierCatalog.s2.d' },
            { icon: "document-text-outline", title: 'guide_content.supplierCatalog.s3.t', description: 'guide_content.supplierCatalog.s3.d' },
            { icon: "create-outline", title: 'guide_content.supplierCatalog.s4.t', description: 'guide_content.supplierCatalog.s4.d' }
        ]
    },
    supplierOrders: {
        title: 'guide_content.supplierOrders.title',
        steps: [
            { icon: "list-outline", title: 'guide_content.supplierOrders.s1.t', description: 'guide_content.supplierOrders.s1.d' },
            { icon: "checkmark-circle-outline", title: 'guide_content.supplierOrders.s2.t', description: 'guide_content.supplierOrders.s2.d' },
            { icon: "document-text-outline", title: 'guide_content.supplierOrders.s3.t', description: 'guide_content.supplierOrders.s3.d' },
            { icon: "analytics-outline", title: 'guide_content.supplierOrders.s4.t', description: 'guide_content.supplierOrders.s4.d' }
        ]
    },
    supplierSettings: {
        title: 'guide_content.supplierSettings.title',
        steps: [
            { icon: "person-circle-outline", title: 'guide_content.supplierSettings.s1.t', description: 'guide_content.supplierSettings.s1.d' },
            { icon: "document-outline", title: 'guide_content.supplierSettings.s2.t', description: 'guide_content.supplierSettings.s2.d' },
            { icon: "information-circle-outline", title: 'guide_content.supplierSettings.s3.t', description: 'guide_content.supplierSettings.s3.d' },
            { icon: "swap-horizontal-outline", title: 'guide_content.supplierSettings.s4.t', description: 'guide_content.supplierSettings.s4.d' },
            { icon: "help-circle-outline", title: 'guide_content.supplierSettings.s5.t', description: 'guide_content.supplierSettings.s5.d' }
        ]
    },
    // ============ TRANSVERSES ============
    login: {
        title: 'guide_content.login.title',
        steps: [
            { icon: "log-in-outline", title: 'guide_content.login.s1.t', description: 'guide_content.login.s1.d' },
            { icon: "logo-google", title: 'guide_content.login.s2.t', description: 'guide_content.login.s2.d' },
            { icon: "eye-outline", title: 'guide_content.login.s3.t', description: 'guide_content.login.s3.d' },
            { icon: "flask-outline", title: 'guide_content.login.s4.t', description: 'guide_content.login.s4.d' }
        ]
    },
    register: {
        title: 'guide_content.register.title',
        steps: [
            { icon: "person-add-outline", title: 'guide_content.register.s1.t', description: 'guide_content.register.s1.d' },
            { icon: "business-outline", title: 'guide_content.register.s2.t', description: 'guide_content.register.s2.d' },
            { icon: "globe-outline", title: 'guide_content.register.s3.t', description: 'guide_content.register.s3.d' },
            { icon: "logo-google", title: 'guide_content.register.s4.t', description: 'guide_content.register.s4.d' }
        ]
    },
    pin: {
        title: 'guide_content.pin.title',
        steps: [
            { icon: "keypad-outline", title: 'guide_content.pin.s1.t', description: 'guide_content.pin.s1.d' },
            { icon: "finger-print-outline", title: 'guide_content.pin.s2.t', description: 'guide_content.pin.s2.d' },
            { icon: "log-out-outline", title: 'guide_content.pin.s3.t', description: 'guide_content.pin.s3.d' }
        ]
    },
    storeSelector: {
        title: 'guide_content.storeSelector.title',
        steps: [
            { icon: "business-outline", title: 'guide_content.storeSelector.s1.t', description: 'guide_content.storeSelector.s1.d' },
            { icon: "swap-horizontal-outline", title: 'guide_content.storeSelector.s2.t', description: 'guide_content.storeSelector.s2.d' },
            { icon: "lock-closed-outline", title: 'guide_content.storeSelector.s3.t', description: 'guide_content.storeSelector.s3.d' }
        ]
    },
    offlineMode: {
        title: 'guide_content.offlineMode.title',
        steps: [
            { icon: "cloud-offline-outline", title: 'guide_content.offlineMode.s1.t', description: 'guide_content.offlineMode.s1.d' },
            { icon: "sync-outline", title: 'guide_content.offlineMode.s2.t', description: 'guide_content.offlineMode.s2.d' },
            { icon: "checkmark-done-outline", title: 'guide_content.offlineMode.s3.t', description: 'guide_content.offlineMode.s3.d' }
        ]
    },
    helpCenter: {
        title: 'guide_content.helpCenter.title',
        steps: [
            { icon: "search-outline", title: 'guide_content.helpCenter.s1.t', description: 'guide_content.helpCenter.s1.d' },
            { icon: "book-outline", title: 'guide_content.helpCenter.s2.t', description: 'guide_content.helpCenter.s2.d' },
            { icon: "sparkles-outline", title: 'guide_content.helpCenter.s3.t', description: 'guide_content.helpCenter.s3.d' },
            { icon: "chatbubble-outline", title: 'guide_content.helpCenter.s4.t', description: 'guide_content.helpCenter.s4.d' },
            { icon: "warning-outline", title: 'guide_content.helpCenter.s5.t', description: 'guide_content.helpCenter.s5.d' }
        ]
    }
};

