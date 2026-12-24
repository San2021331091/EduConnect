"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

import { fetchServerById } from "@/app/utils/fetchServerById";
import { fetchUser } from "@/app/utils/fetchUser";
import { Server } from "@/app/model/server/server";
import { User } from "@/app/model/user/user";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import Image from "next/image";

import ServerDropdown from "@/components/ServerDropdown";
import { CircularProgress } from "@/components/ui/circular-progress";

import TextChannel from "@/components/channels/TextChannel";
import AudioChannel from "@/components/channels/AudioChannel";
import VideoChannel from "@/components/channels/VideoChannel";

import { Menu, Pencil, Trash2, Users, X } from "lucide-react";
import { Channel } from "@/app/model/channels/channels";
import EditChannelModal from "@/components/modals/EditChannelModal";
import DeleteChannelAlert from "@/components/modals/DeleteChannelAlert";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

const ServerGet: React.FC = (): React.JSX.Element => {
  const params = useParams<{ serverId: string }>();

  const [server, setServer] = useState<Server | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [editModalChannel, setEditModalChannel] = useState<Channel | null>(
    null
  );
  const [deleteModalChannel, setDeleteModalChannel] = useState<Channel | null>(
    null
  );

  const [channelSearch, setChannelSearch] = useState<string>("");
  const [showWelcome, setShowWelcome] = useState<boolean>(false);
  const [mobileChannelsOpen, setMobileChannelsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);

  const selectChannel = (id: string) => {
    setActiveChannelId(id);
    setMobileChannelsOpen(false);
  };

  /* ================= LOAD SERVER & USER ================= */
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);

      const user = await fetchUser();
      setCurrentUser(user);

      // If serverId === user.userID, show welcome alert instead of fetching server
      if (params?.serverId === user?.userID) {
        setShowWelcome(true);
        setServer(null); // no server yet
        setActiveChannelId(null);
        setLoading(false);
        return;
      }
      

      // Otherwise, fetch server normally
      const serverData = params?.serverId
        ? await fetchServerById(params?.serverId)
        : null;
      setServer(serverData);
      setActiveChannelId(serverData?.channels[0]?.id ?? null);
      setLoading(false);
    };

    loadData();
  }, [params?.serverId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-dvh bg-background">
        <CircularProgress
          value={50}
          size={60}
          strokeWidth={6}
          className="text-blue-500"
        />
      </div>
    );
  }
 
  if (showWelcome && currentUser) {
    return (
      <div className="flex items-center justify-center h-dvh bg-background">
        <div className="w-full max-w-md px-4">
          <Alert>
            <AlertTitle>Welcome!</AlertTitle>
            <AlertDescription>
              Welcome to your server! Start by creating channels to invite your
              friends.
            </AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }
  if (!server || !currentUser ) {
    return (
      <div className="flex items-center justify-center h-dvh bg-background text-muted-foreground">
        Server or user not found
      </div>
    );
  }

 


  const activeChannel = server.channels.find((c) => c.id === activeChannelId);

  /* FILTER CHANNELS */
  const filteredChannels = server.channels.filter((channel) =>
    channel.name.toLowerCase().includes(channelSearch.toLowerCase())
  );

  /* GROUP CHANNELS */
  const groupedChannels = {
    TEXT: filteredChannels.filter((c) => c.type === "TEXT"),
    AUDIO: filteredChannels.filter((c) => c.type === "AUDIO"),
    VIDEO: filteredChannels.filter((c) => c.type === "VIDEO"),
  };

  return (
    <div className="relative flex h-dvh overflow-hidden bg-background text-foreground">
      {/* Mobile drawer backdrop */}
      {(mobileChannelsOpen || membersOpen) && (
        <button
          type="button"
          aria-label="Close panel"
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => {
            setMobileChannelsOpen(false);
            setMembersOpen(false);
          }}
        />
      )}

      {/* ================= CHANNEL SIDEBAR =================
          Drawer on phones, static column from tablet (md) up. */}
      <aside
        className={`fixed inset-y-0 left-16 z-40 flex w-[min(18rem,calc(100vw-4rem))] shrink-0 flex-col border bg-muted transition-transform duration-200 sm:left-18 md:static md:z-auto md:w-56 md:translate-x-0 md:bg-muted/40 lg:w-64 ${
          mobileChannelsOpen ? "translate-x-0" : "-translate-x-[calc(100%+4rem)]"
        }`}
      >
        <div className="p-4 font-semibold">
          <ServerDropdown server={server} setServer={setServer} />
        </div>

        <Separator />

        <div className="px-3 py-2">
          <Input
            value={channelSearch}
            onChange={(e) => setChannelSearch(e.target.value)}
            placeholder="Search channels"
            className="h-10 text-base sm:h-8 sm:text-sm"
          />
        </div>

        <ScrollArea className="m-2 min-h-0 flex-1 space-y-4 px-1 sm:m-3 sm:px-2">
          {/* ================= TEXT CHANNELS ================= */}
          {groupedChannels.TEXT.length > 0 && (
            <div>
              <p className="px-2 mb-1 text-xs font-semibold text-muted-foreground">
                TEXT CHANNELS
              </p>
              {groupedChannels.TEXT.map((channel: Channel) => (
                <div
                  key={channel.id}
                  className="relative flex items-center w-full justify-between mb-1 group"
                >
                  <Button
                    variant={
                      activeChannelId === channel.id ? "secondary" : "ghost"
                    }
                    className="min-h-11 w-full min-w-0 justify-start truncate pr-14 text-left"
                    onClick={() => selectChannel(channel.id)}
                  >
                    {channel.name.toUpperCase()}
                  </Button>

                  {/* Edit Icon */}
                  <Pencil
                    size={16}
                    className="absolute right-9 cursor-pointer p-1 text-muted-foreground hover:text-foreground lg:hidden lg:group-hover:block"
                    onClick={() => setEditModalChannel(channel)}
                  />

                  {/* Delete Icon */}

                  <Trash2
                    size={16}
                    className={`absolute right-2 cursor-pointer p-1 text-red-500 hover:text-red-600 lg:hidden lg:group-hover:block ${
                      server.channels.length === 1
                        ? "opacity-40 cursor-not-allowed hover:text-red-500"
                        : ""
                    }`}
                    onClick={() => {
                      if (server.channels.length > 1)
                        setDeleteModalChannel(channel);
                    }}
                  />
                </div>
              ))}
            </div>
          )}

          {/* ================= AUDIO CHANNELS ================= */}
          {groupedChannels.AUDIO.length > 0 && (
            <div>
              <p className="px-2 mb-1 text-xs font-semibold text-muted-foreground">
                AUDIO CHANNELS
              </p>
              {groupedChannels.AUDIO.map((channel: Channel) => (
                <div
                  key={channel.id}
                  className="relative flex items-center w-full justify-between mb-1 group"
                >
                  <Button
                    variant={
                      activeChannelId === channel.id ? "secondary" : "ghost"
                    }
                    className="min-h-11 w-full min-w-0 justify-start truncate pr-14 text-left"
                    onClick={() => selectChannel(channel.id)}
                  >
                    🔊 {channel.name.toUpperCase()}
                  </Button>

                  {/* Edit Icon */}
                  <Pencil
                    size={16}
                    className="absolute right-9 cursor-pointer p-1 text-muted-foreground hover:text-foreground lg:hidden lg:group-hover:block"
                    onClick={() => setEditModalChannel(channel)}
                  />

                  {/* Delete Icon */}
                  <Trash2
                    size={16}
                    className={`absolute right-2 cursor-pointer p-1 text-red-500 hover:text-red-600 lg:hidden lg:group-hover:block ${
                      server.channels.length === 1
                        ? "opacity-40 cursor-not-allowed hover:text-red-500"
                        : ""
                    }`}
                    onClick={() => {
                      if (server.channels.length > 1)
                        setDeleteModalChannel(channel);
                    }}
                  />
                </div>
              ))}
            </div>
          )}

          {/* ================= VIDEO CHANNELS ================= */}
          {groupedChannels.VIDEO.length > 0 && (
            <div>
              <p className="px-2 mb-1 text-xs font-semibold text-muted-foreground">
                VIDEO CHANNELS
              </p>
              {groupedChannels.VIDEO.map((channel: Channel) => (
                <div
                  key={channel.id}
                  className="relative flex items-center w-full justify-between mb-1 group"
                >
                  <Button
                    variant={
                      activeChannelId === channel.id ? "secondary" : "ghost"
                    }
                    className="min-h-11 w-full min-w-0 justify-start truncate pr-14 text-left"
                    onClick={() => selectChannel(channel.id)}
                  >
                    📹 {channel.name.toUpperCase()}
                  </Button>

                  {/* Edit Icon */}
                  <Pencil
                    size={16}
                    className="absolute right-9 cursor-pointer p-1 text-muted-foreground hover:text-foreground lg:hidden lg:group-hover:block"
                    onClick={() => setEditModalChannel(channel)}
                  />

                  {/* Delete Icon */}

                  <Trash2
                    size={16}
                    className={`absolute right-2 cursor-pointer p-1 text-red-500 hover:text-red-600 lg:hidden lg:group-hover:block ${
                      server.channels.length === 1
                        ? "opacity-40 cursor-not-allowed hover:text-red-500"
                        : ""
                    }`}
                    onClick={() => {
                      if (server.channels.length > 1)
                        setDeleteModalChannel(channel);
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </aside>

      {/* ================= MAIN CONTENT ================= */}
      <main className="flex min-w-0 flex-1 flex-col sm:m-3">
        {/* HEADER */}
        <div className="flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:h-12 sm:px-4">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11 shrink-0 md:hidden"
            aria-label="Open channel list"
            onClick={() => setMobileChannelsOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>
          <span className="min-w-0 flex-1 truncate font-semibold text-sm">
            {activeChannel?.name.toUpperCase()}
          </span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11 shrink-0 lg:hidden"
            aria-label="Toggle member list"
            onClick={() => setMembersOpen((open) => !open)}
          >
            <Users className="h-5 w-5" />
          </Button>
        </div>

        {/* DYNAMIC CHANNEL RENDERING */}
        {activeChannel?.type === "TEXT" && (
          <TextChannel
            channelId={activeChannel?.id}
            userId={currentUser?.userID}
            server={server}
          />
        )}

        {activeChannel?.type === "AUDIO" && (
          <AudioChannel
            channelId={activeChannel?.id}
            userId={currentUser?.userID}
            server={server}
          />
        )}

        {activeChannel?.type === "VIDEO" && (
          <VideoChannel
            channelId={activeChannel?.id}
            userId={currentUser?.userID}
            server={server}
          />
        )}
      </main>

      {/* ================= MEMBERS ================= */}
      <aside
        className={`fixed inset-y-0 right-0 z-40 w-[min(18rem,85vw)] shrink-0 overflow-y-auto border-l bg-muted px-3 transition-transform duration-200 lg:static lg:z-auto lg:w-60 lg:translate-x-0 lg:bg-muted/40 ${
          membersOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between p-3 text-xs text-muted-foreground">
          <span>MEMBERS — {server.members.length}</span>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-11 lg:hidden"
            aria-label="Close member list"
            onClick={() => setMembersOpen(false)}
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
        {server.members.map((member) => {
          const hasImage = Boolean(member?.profile?.imgURL);
          const displayName = member?.profile?.name || member?.role;

          return (
            <div key={member?.id} className="flex min-w-0 items-center gap-3 py-2">
              {hasImage ? (
                <Image
                  src={member?.profile?.imgURL}
                  alt={displayName}
                  width={32}
                  height={32}
                  className="rounded-full border border-gray-300"
                  unoptimized
                />
              ) : (
                <Avatar className="h-8 w-8">
                  <AvatarFallback>
                    {displayName.charAt(0).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              )}

              <span className="text-sm truncate">{displayName}</span>
            </div>
          );
        })}
      </aside>
      {/* EDIT MODAL */}
      {editModalChannel && (
        <EditChannelModal
          channelId={editModalChannel.id}
          initialName={editModalChannel.name}
          onUpdate={(newName) => {
            setServer((prev) =>
              prev
                ? {
                    ...prev,
                    channels: prev.channels.map((c) =>
                      c.id === editModalChannel.id ? { ...c, name: newName } : c
                    ),
                  }
                : prev
            );
          }}
          onClose={() => setEditModalChannel(null)} // modal disappears
        />
      )}

      {/* DELETE MODAL */}
      {deleteModalChannel && (
        <DeleteChannelAlert
          channelId={deleteModalChannel.id}
          onDelete={() => {
            setServer((prev) =>
              prev
                ? {
                    ...prev,
                    channels: prev.channels.filter(
                      (c) => c.id !== deleteModalChannel.id
                    ),
                  }
                : prev
            );
            if (activeChannelId === deleteModalChannel.id)
              setActiveChannelId(null);
          }}
          onClose={() => setDeleteModalChannel(null)} // closes the modal
        />
      )}
    </div>
  );
};

export default ServerGet;
