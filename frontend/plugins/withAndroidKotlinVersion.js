const { withProjectBuildGradle } = require('expo/config-plugins');

const MARKER = '[withAndroidKotlinVersion]';
const REPLACEMENT_LINE = `classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:\${findProperty('android.kotlinVersion') ?: '2.2.21'}") // ${MARKER}`;

const KOTLIN_CLASSPATH_RE = /classpath\s*\(\s*(['"])org\.jetbrains\.kotlin:kotlin-gradle-plugin(?::[^'"]+)?\1\s*\)/;
const RN_PLUGIN_CLASSPATH_RE = /classpath\s*\(\s*(['"])com\.facebook\.react:react-native-gradle-plugin\1\s*\)/;

/**
 * Force explicitement la version de org.jetbrains.kotlin:kotlin-gradle-plugin
 * dans android/build.gradle pour aligner le compilateur Kotlin avec
 * android.kotlinVersion (2.2.21) au lieu du 2.1.20 tiré transitivement par
 * @react-native/gradle-plugin (requis par @stripe/stripe-terminal-react-native 6.2.0).
 */
module.exports = function withAndroidKotlinVersion(config) {
  return withProjectBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'groovy') {
      return modConfig;
    }

    const contents = modConfig.modResults.contents;
    if (contents.includes(MARKER)) {
      return modConfig;
    }

    if (KOTLIN_CLASSPATH_RE.test(contents)) {
      modConfig.modResults.contents = contents.replace(KOTLIN_CLASSPATH_RE, REPLACEMENT_LINE);
      return modConfig;
    }

    if (RN_PLUGIN_CLASSPATH_RE.test(contents)) {
      modConfig.modResults.contents = contents.replace(
        RN_PLUGIN_CLASSPATH_RE,
        (match) => `${match}\n    ${REPLACEMENT_LINE}`
      );
      return modConfig;
    }

    throw new Error(
      'Impossible de trouver kotlin-gradle-plugin ou react-native-gradle-plugin dans android/build.gradle.'
    );
  });
};
