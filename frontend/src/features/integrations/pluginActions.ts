import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Integration, Look } from '../../services/integrationService';
import type { PluginProfile } from '../../services/pluginService';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';

/** What went wrong with the last action on each plugin, keyed by plugin, so it shows on that plugin's tile. */
export function useTileErrors() {
  const [errors, setErrors] = useState<Record<string, ServiceError>>({});
  const fail = useCallback(
    (key: string, error: ServiceError) => setErrors((all) => ({ ...all, [key]: error })),
    [],
  );
  const clear = useCallback(
    (key: string) =>
      setErrors((all) => {
        if (!(key in all)) return all;
        const next = { ...all };
        delete next[key];
        return next;
      }),
    [],
  );
  return { errors, fail, clear };
}

/**
 * The on/off switches of built-in and workspace plugins. Each flips at once and the server's answer replaces only that
 * card, so nothing else on the page redraws; a refusal flips it back and shows on the tile.
 */
function useSwitches(
  fail: (key: string, error: ServiceError) => void,
  clear: (key: string) => void,
) {
  const { integrations, plugins } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const integrationsKey = ['integrations', user?.id];
  const customKey = ['custom-plugins', user?.id];
  const customToggle = useMutation<PluginProfile, ServiceError, { key: string; enabled: boolean }>({
    mutationFn: (value) =>
      plugins
        ? plugins.setEnabled(value.key, value.enabled)
        : Promise.reject(new ServiceError('unavailable')),
    onMutate: async (value) => {
      clear(value.key);
      await client.cancelQueries({ queryKey: customKey });
      client.setQueryData<PluginProfile[]>(customKey, (list) =>
        list?.map((item) => (item.key === value.key ? { ...item, enabled: value.enabled } : item)),
      );
    },
    onError: (error, value) => {
      fail(value.key, error);
      client.setQueryData<PluginProfile[]>(customKey, (list) =>
        list?.map((item) => (item.key === value.key ? { ...item, enabled: !value.enabled } : item)),
      );
    },
    onSuccess: (saved, value) => {
      client.setQueryData<PluginProfile[]>(customKey, (list) =>
        list?.map((item) =>
          item.key === saved.key && item.enabled === value.enabled ? saved : item,
        ),
      );
    },
    retry: false,
  });
  const availability = useMutation<
    Integration,
    ServiceError,
    { provider: Integration['provider']; enabled: boolean }
  >({
    mutationFn: (value) =>
      integrations?.setEnabled
        ? integrations.setEnabled(value.provider, value.enabled)
        : Promise.reject(new ServiceError('unavailable')),
    onMutate: async (value) => {
      clear(value.provider);
      await client.cancelQueries({ queryKey: integrationsKey });
      client.setQueryData<Integration[]>(integrationsKey, (list) =>
        list?.map((item) =>
          item.provider === value.provider ? { ...item, enabled: value.enabled } : item,
        ),
      );
    },
    onError: (error, value) => {
      fail(value.provider, error);
      client.setQueryData<Integration[]>(integrationsKey, (list) =>
        list?.map((item) =>
          item.provider === value.provider ? { ...item, enabled: !value.enabled } : item,
        ),
      );
    },
    onSuccess: (saved, value) => {
      client.setQueryData<Integration[]>(integrationsKey, (list) =>
        list?.map((item) =>
          item.provider === saved.provider && item.enabled === value.enabled ? saved : item,
        ),
      );
    },
    retry: false,
  });
  return { customToggle, availability };
}

/** The plugin actions: switch on or off, connect, sync, disconnect, change icon, move to Trash. Failures go to the tile. */
export function usePluginActions(onNotice: (message: string) => void) {
  const { integrations, plugins } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const tiles = useTileErrors();
  const { fail, clear } = tiles;
  const integrationsKey = ['integrations', user?.id];
  const { customToggle, availability } = useSwitches(fail, clear);
  const connect = useMutation<{ authorizationUrl: string }, ServiceError, Integration['provider']>({
    mutationFn: (provider) =>
      integrations?.connect
        ? integrations.connect(provider)
        : Promise.reject(new ServiceError('unavailable')),
    onMutate: (provider) => clear(provider),
    onError: (error, provider) => fail(provider, error),
    onSuccess: (value) => {
      window.location.assign(value.authorizationUrl);
    },
    retry: false,
  });
  // A workspace plugin that reads an API is synced by the REST / JSON plugin; {@code key} names the tile that asked.
  const syncNow = useMutation<
    Integration,
    ServiceError,
    { provider: Integration['provider']; key: string }
  >({
    mutationFn: (value) =>
      integrations?.sync
        ? integrations.sync(value.provider)
        : Promise.reject(new ServiceError('unavailable')),
    onMutate: (value) => clear(value.key),
    onError: (error, value) => fail(value.key, error),
    onSuccess: async () => {
      onNotice('Sync started. Its status updates on the tile.');
      await client.invalidateQueries({ queryKey: integrationsKey });
    },
    retry: false,
  });
  const disconnect = useMutation<void, ServiceError, Integration['provider']>({
    mutationFn: (provider) =>
      integrations?.disconnect
        ? integrations.disconnect(provider)
        : Promise.reject(new ServiceError('unavailable')),
    onMutate: (provider) => clear(provider),
    onError: (error, provider) => fail(provider, error),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: integrationsKey });
    },
    retry: false,
  });
  const toTrash = useMutation<void, ServiceError, { key: string; name: string }>({
    mutationFn: (value) =>
      plugins ? plugins.trash(value.key) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (_value, moved) => {
      onNotice(moved.name + ' moved to Trash. Restore it from Trash at any time.');
      await Promise.all(
        ['integrations', 'custom-plugins', 'plugin-trash'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
    retry: false,
  });
  const look = useMutation<void, ServiceError, { key: string; custom: boolean; look: Look }>({
    mutationFn: (value) =>
      value.custom
        ? plugins
          ? plugins.setLook(value.key, value.look)
          : Promise.reject(new ServiceError('unavailable'))
        : integrations?.setLook
          ? integrations.setLook(value.key as Integration['provider'], value.look)
          : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      await Promise.all(
        ['integrations', 'custom-plugins'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
    retry: false,
  });
  const account = usePersonalAccounts(fail, clear, onNotice);
  return {
    tiles,
    customToggle,
    availability,
    connect,
    syncNow,
    disconnect,
    toTrash,
    look,
    account,
    notify: onNotice,
  };
}

/** A person's own account on a workspace plugin that runs through MCP: linking (the server tries the token first) and removing. */
function usePersonalAccounts(
  fail: (key: string, error: ServiceError) => void,
  clear: (key: string) => void,
  onNotice: (message: string) => void,
) {
  const { plugins } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const customKey = ['custom-plugins', user?.id];
  const link = useMutation<
    PluginProfile,
    ServiceError,
    { key: string; name: string; token: string }
  >({
    mutationFn: (value) =>
      plugins
        ? plugins.linkAccount(value.key, value.token)
        : Promise.reject(new ServiceError('unavailable')),
    onMutate: (value) => clear(value.key),
    onSuccess: (saved, value) => {
      client.setQueryData<PluginProfile[]>(customKey, (list) =>
        list?.map((item) => (item.key === saved.key ? saved : item)),
      );
      onNotice('Your ' + value.name + ' account is connected.');
    },
    retry: false,
  });
  const unlink = useMutation<void, ServiceError, { key: string; name: string }>({
    mutationFn: (value) =>
      plugins ? plugins.unlinkAccount(value.key) : Promise.reject(new ServiceError('unavailable')),
    onMutate: (value) => clear(value.key),
    onError: (error, value) => fail(value.key, error),
    onSuccess: async (_value, removed) => {
      onNotice('Your ' + removed.name + ' account is disconnected.');
      await client.invalidateQueries({ queryKey: customKey });
    },
    retry: false,
  });
  return { link, unlink };
}
