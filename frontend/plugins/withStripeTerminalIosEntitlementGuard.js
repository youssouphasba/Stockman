const { withEntitlementsPlist } = require('expo/config-plugins');

const TAP_TO_PAY_IOS_ENTITLEMENT = 'com.apple.developer.proximity-reader.payment.acceptance';

/**
 * Empêche l'échec de signature EAS iOS tant qu'Apple n'a pas approuvé
 * l'entitlement gratuit « Tap to Pay on iPhone ».
 * Définir ENABLE_IOS_TAP_TO_PAY=1 lors du build iOS une fois l'approbation reçue.
 */
module.exports = function withStripeTerminalIosEntitlementGuard(config) {
  return withEntitlementsPlist(config, (modConfig) => {
    if (process.env.ENABLE_IOS_TAP_TO_PAY === '1') {
      modConfig.modResults[TAP_TO_PAY_IOS_ENTITLEMENT] = true;
    } else if (modConfig.modResults && TAP_TO_PAY_IOS_ENTITLEMENT in modConfig.modResults) {
      delete modConfig.modResults[TAP_TO_PAY_IOS_ENTITLEMENT];
    }
    return modConfig;
  });
};
