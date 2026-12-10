import 'vuetify/styles';
import { createVuetify } from 'vuetify';
import colors from 'vuetify/util/colors';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import { mdiFileDocument } from '@mdi/js';

export default createVuetify({
  theme: {
    defaultTheme: 'dark',
    themes: {
      dark: {
        colors: {
          primary: colors.deepPurple.lighten1,
          background: colors.grey.darken4,
          surface: colors.grey.darken3,
          'surface-light': colors.grey.darken2,
          link: colors.cyan.base,
          panel: colors.blue.base,
          'on-panel': colors.shades.white,
          incomplete: colors.lightBlue.lighten3,
          'rarity-current': colors.lightBlue.lighten3,
          'voice-zip': colors.blue.lighten3,
          'voice-cached': colors.green.base,
          'voice-loading': colors.orange.base,
        },
      },
    },
  },
  defaults: {
    VAlert: { variant: 'tonal', density: 'compact' },
    VAvatar: { tag: 'span' },
    VProgressCircular: { tag: 'span' },
    VCheckbox: { density: 'compact', hideDetails: true },
    VRadioGroup: { density: 'compact', hideDetails: true },
    VSlider: { density: 'compact', hideDetails: true },
    VRangeSlider: { density: 'compact', hideDetails: true },
    VSelect: { variant: 'outlined', density: 'compact', hideDetails: true },
    VAutocomplete: { density: 'compact', hideDetails: true },
    VTextField: { variant: 'outlined', density: 'compact', hideDetails: true },
    VFileInput: { density: 'compact', hideDetails: true },
    VSwitch: { density: 'compact', hideDetails: true },
    VTable: { density: 'compact' },
    VFileUploadItem: { fileIcon: mdiFileDocument },
  },
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: {
      mdi,
    },
  },
});
