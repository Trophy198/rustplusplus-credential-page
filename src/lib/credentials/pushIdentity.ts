import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import type { FcmCredentials } from './credentials';

const { AndroidFCM } = require('@liamcottle/push-receiver');

export interface PushIdentity {
  fcmCredentials: FcmCredentials;
  deviceId: string;
  pushToken: string;
}

/** Registers a new push device with Google and exchanges it for an Expo push token. */
export async function createPushIdentity(): Promise<PushIdentity> {
  const deviceId = uuidv4();
  const fcmCredentials: FcmCredentials = await AndroidFCM.register(
    process.env.API_KEY,
    process.env.PROJECT_ID,
    process.env.GCM_SENDER_ID,
    process.env.GMS_APP_ID,
    process.env.ANDROID_PACKAGE_NAME,
    process.env.ANDROID_PACKAGE_CERT,
  );
  const response = await axios.post('https://exp.host/--/api/v2/push/getExpoPushToken', {
    type: 'fcm',
    deviceId,
    development: false,
    appId: 'com.facepunch.rust.companion',
    deviceToken: fcmCredentials.fcm.token,
    projectId: '49451aca-a822-41e6-ad59-955718d0ff9c',
  });
  return { fcmCredentials, deviceId, pushToken: response.data.data.expoPushToken };
}
