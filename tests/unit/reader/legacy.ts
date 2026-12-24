import type { KeyPairMaterial } from '../../../src/shared/types';

/**
 * Messages written by version 1.0.1 itself, not by the code under test: people have such messages in
 * their chats, and they must stay readable. The key pair was made for this file and is used nowhere else.
 */
const SPKI =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwEsCON0mcrrZYtZB6S6YyR8SPpzuou1rP4sKmrHsXt6lRRBOgIiWHFQbgZzrO0p2ux' +
  'VvPaO7n3E4yaT8r470FRky/OWKWVU7r0Px84Cgy70SlFo8eQ71gPxAoS5RkIjnUJEXmHUza/ruHYgRVUBCAupjgUK5zOQ5TxvLfA+UUdK/IZV0' +
  'ZeHQCmi/2xgdTvxEJwpwQXTONtDDVXKFriC/hwZHMAjXAQkZY2FSZptLQpetkrZ+DS8scW/E1N+fVnNH6bR4xg3+L5Y+VM4eCGG3a/2ybeF7I/' +
  '4YwqGfBrBz8lGqYkzGjC0JN0pdMdidniAcwbG4aNwMAPU0+8pW44CDdQIDAQAB';

const PKCS8 =
  'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDASwI43SZyutli1kHpLpjJHxI+nO6i7Ws/iwqasexe3qVFEE6AiJYcVBuBnO' +
  's7Sna7FW89o7ufcTjJpPyvjvQVGTL85YpZVTuvQ/HzgKDLvRKUWjx5DvWA/EChLlGQiOdQkReYdTNr+u4diBFVQEIC6mOBQrnM5DlPG8t8D5RR' +
  '0r8hlXRl4dAKaL/bGB1O/EQnCnBBdM420MNVcoWuIL+HBkcwCNcBCRljYVJmm0tCl62Stn4NLyxxb8TU359Wc0fptHjGDf4vlj5Uzh4IYbdr/b' +
  'Jt4Xsj/hjCoZ8GsHPyUapiTMaMLQk3Sl0x2J2eIBzBsbho3AwA9TT7ylbjgIN1AgMBAAECggEAGrHPCynYTpEV4Jyx5bcsSq9fjwWmM0QWYWnh' +
  '/Pu6PqlV9DKBU2KixCgA8YthNIfv16TwHnR+dXH4WjXnRk/oHo2zAFy1ShWFBZ2/FvjCWcZTr/ie8IddGZzrM/UEKbZ3tj2OMwICM3lQWRUsot' +
  'Ma1uDHE4i51nHQauUG6KAZDQqgrw0+zEsXiR7g+UZb+LqYYTVRPfXc1I+70eDQCzGWJULghLA57OtIrp+PAWRTBkE+ylHxorP/iyHZFW/Oc8wP' +
  'xHMGloUxgWsF2Z5tannkYQmPuPzR10bJ3Fv0XWvz2aWpsIFGBCj8NR1jF38jEa5/8XpdsHVW6JSd6y7GQISluQKBgQD49QTzbwJ3IPM0KWKXNM' +
  'shN+MHA6FrtaVHF63froYHF9V2WRqnfq+YoE6VjVoEnpMXAUxpSCQfj0jB4EPSSivJX+qmGuRZu9sLvBQRgYuVWJJJMK6S52Uw/XcFgbFiIsuI' +
  '8NHJb3agZekeCOYeAVLsp1Vwr7GDr80cAKWeao0YuwKBgQDFu57NWBB7LZkNoaIEaVtBjc4IL4AhUy0psfXkaJHY8CWRF0oRM03PC2//ZYOOts' +
  '56N5O6CM9VndmuniS5TmOlBEd1Ub7/micn4tWmwQugq8K6779nwXKMoHrF04yDDKdLwhjUGlIddhyHHLqZs5sACzanpp9SvpIbk0tl73FpjwKB' +
  'gQCzXUxY2uTq0VmHfj2i9Q1YfHxbxFjbUj6mzr+dxY6Ys6o+nwneHR8EFpMnmnR9mYYd7/iObcRg3Imt7RbP/lI3vpw/Wmak4/x4IuROjIf1bJ' +
  '/QjXtpKb+1IRhMZllXe/wqSF7NAzpza5kd44lvmsKU8CZVjq+VUeazwx+P1/KaGwKBgHxno+0MGCp3sNELvZTK+JhQ8Kzjvdi5rTOLfOp9BC4a' +
  'QXh8z6PsxGqchpWIN/JFf7kTWIV2X4Q9cSTU6MQR1s2O2KquiN3mDfahV8y3rmojRrw4dROBeWGS4kuu4rvc7TDT6K0h9kIE+sPjRl/HyaCIbZ' +
  'WjVqBHuENTM9/pe1BvAoGAPRpDB5jxTmvPKz0omhBOKRKRCL044X5IasLBqK/eYwhppjONgbC1JyLgBYG1xH/x7izq9kL4ycSPN9camZ3F2Dl5' +
  'z7IE69rCzwIyr7sEk8cQbr+xLQqj+Mzi66Wm5EfxCw8pxiccSS3ZwgJVKXDyfnoWINpUemzWH378p8bkYNk=';

export const LEGACY_KEY: KeyPairMaterial = {
  spki: SPKI,
  pkcs8: PKCS8,
  fingerprint: '44e8b6b1b4abe883d6dcc49252c3a34ff380d7d700a0b7430c67199d2b35a14f',
  bits: 2048,
};

export const LEGACY_TEXT = 'Chào Lan,\nhẹn 9 giờ sáng mai nhé 🙂';

export const LEGACY_MESSAGE =
  '<@@#@!#$@>E1AQFE6LaxtKvogwEAI3HJAiBqufFtNBg8bUwtONmrXw+Jc3Vp1HKBPsedn4bvBHzci50mucM+2AI9WmMvb+HE2maEtit25nk2tI' +
  '939KjDYFvilhoX0tvbB+ZfDqDYW+g6jZslGzh3/6rBYLB3bKxU6xoU6CMafA2mBkASQHCVr6cX4tn/wm0z3mCfAp1p4aR3gtM+UbveZS2dnj+s' +
  'K3KvZIDAOMbDIW7xyUuflGV/J4Feghk8nw/clDr89XP0Cj2Ke/qK+ZCIPxbVm7yoSotfTnnK7pwY0mIq4RqYAWN/Fme4UH6pmini/XjQFGxswf' +
  'ee0StJJchmSCGV3XIf2j4QuN05Dqr1KyAzIY4DqFVmMUP/hKQGaZoIx/9aGUpO1trIW+s6wRaZV2x0vjDMR0EoFghUhBWFg/pjxmuBdpi6KPz5' +
  'Os6y+lqLfpPIbV7lhCe3SCYpQg==';

/** The message with the public key of LEGACY_KEY. */
export const LEGACY_KEY_MESSAGE =
  '<@@#@!#$@>K1MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwEsCON0mcrrZYtZB6S6YyR8SPpzuou1rP4sKmrHsXt6lRRBOgIiWHF' +
  'QbgZzrO0p2uxVvPaO7n3E4yaT8r470FRky/OWKWVU7r0Px84Cgy70SlFo8eQ71gPxAoS5RkIjnUJEXmHUza/ruHYgRVUBCAupjgUK5zOQ5TxvL' +
  'fA+UUdK/IZV0ZeHQCmi/2xgdTvxEJwpwQXTONtDDVXKFriC/hwZHMAjXAQkZY2FSZptLQpetkrZ+DS8scW/E1N+fVnNH6bR4xg3+L5Y+VM4eCG' +
  'G3a/2ybeF7I/4YwqGfBrBz8lGqYkzGjC0JN0pdMdidniAcwbG4aNwMAPU0+8pW44CDdQIDAQAB';
