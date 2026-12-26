import { NextRequest, NextResponse } from 'next/server';
import { PRIMARY_COMMERCE_ID } from '../../../../lib/commerce/tenant';
import { resolveCommerce } from '../../../../lib/commerceResolver';
import { db } from '../../../../lib/firebaseAdmin';
import { createAvatarGetHandler } from '../../../../lib/security/avatarHandler';
import {
  fetchWhatsappChannelOgImage,
  isChannelCodeOwnedByButtons,
} from '../../../../lib/security/channelAvatar';

export const dynamic = 'force-dynamic';

const handleAvatarGet = createAvatarGetHandler({
  botServerUrl:
    process.env.BOT_SERVER_URL ||
    process.env.NEXT_PUBLIC_BOT_SERVER_URL ||
    'https://botwhatsappbeily-333769495786.us-west1.run.app',
  lookupCachedAvatarUrl: async (validJid: string) => {
    if (!db) return null;
    const doc = await db.collection('avatar_cache').doc(validJid).get();
    if (!doc.exists) return null;
    const url = doc.data()?.url;
    return typeof url === 'string' && url.trim() ? url.trim() : null;
  },
  isOwnedChannelCode: async (channelCode: string) => {
    const resolved = await resolveCommerce(PRIMARY_COMMERCE_ID);
    return isChannelCodeOwnedByButtons(channelCode, resolved?.data?.buttons);
  },
  lookupChannelAvatarUrl: async (channelCode: string) => {
    return fetchWhatsappChannelOgImage(channelCode);
  },
});

export async function GET(
  request: NextRequest,
  { params }: { params: { jid: string } }
) {
  const clientIp =
    request.headers.get('x-forwarded-for') ||
    request.headers.get('x-real-ip') ||
    'unknown';

  const result = await handleAvatarGet({
    rawJid: params?.jid ?? '',
    shape: request.nextUrl.searchParams.get('shape'),
    clientIp,
  });

  return new NextResponse(result.body as BodyInit, {
    status: result.status,
    headers: result.headers,
  });
}
