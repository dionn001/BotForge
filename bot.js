const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits
} = require("discord.js");

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const GUILD_ID = process.env.DISCORD_GUILD_ID || "";
const WELCOME_CHANNEL_ID = process.env.WELCOME_CHANNEL_ID || "";
const WELCOME_ROLE_ID = process.env.WELCOME_ROLE_ID || "";
const STAFF_ROLE_ID = process.env.STAFF_ROLE_ID || "";
const PORTAL_API_URL = (process.env.PORTAL_API_URL || "").replace(/\/+$/, "");
const PORTAL_API_KEY = process.env.PORTAL_API_KEY || "";

if (!DISCORD_TOKEN || !CLIENT_ID) {
  console.error("Zet DISCORD_TOKEN en DISCORD_CLIENT_ID in je Render Environment Variables.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

const STAFF_ROLES = [
  "Support",
  "Junior Developer",
  "Senior Dev",
  "Lead Dev",
  "Moderator",
  "Hosting & Bot Ops"
];

const commands = [
  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Controleer of de bot online is en wat de latentie is"),

  new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Open een ticket voor een bot, hosting of hulp")
    .addStringOption((opt) =>
      opt
        .setName("onderwerp")
        .setDescription("Korte omschrijving van je ticket")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("apply")
    .setDescription("Solliciteer voor een staff-rol")
    .addStringOption((opt) =>
      opt
        .setName("rol")
        .setDescription("Kies de rol waarvoor je solliciteert")
        .setRequired(true)
        .addChoices(...STAFF_ROLES.map((r) => ({ name: r, value: r })))
    )
    .addStringOption((opt) =>
      opt
        .setName("ervaring")
        .setDescription("Korte info over je ervaring of beschikbaarheid")
        .setRequired(false)
    )
].map((cmd) => cmd.toJSON());

async function syncSlashCommands() {
  const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
  try {
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
      console.log(`Slash commands geregistreerd voor guild ${GUILD_ID}.`);
    } else {
      await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
      console.log("Globale slash commands geregistreerd.");
    }
  } catch (err) {
    console.error("Fout bij registreren van slash commands:", err);
  }
}

async function notifyPortal(payload) {
  if (!PORTAL_API_URL) return;
  try {
    const headers = { "Content-Type": "application/json" };
    if (PORTAL_API_KEY) {
      headers["x-bot-api-key"] = PORTAL_API_KEY;
    }
    await fetch(`${PORTAL_API_URL}/api/bot-events`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
  } catch (err) {
    console.error("Koppeling met portal mislukt:", err.message);
  }
}

client.once("clientReady", async () => {
  console.log(`BotForge bot online als ${client.user.tag}`);
  await syncSlashCommands();
});

client.on("guildMemberAdd", async (member) => {
  try {
    if (WELCOME_ROLE_ID) {
      const role = member.guild.roles.cache.get(WELCOME_ROLE_ID);
      if (role) {
        await member.roles.add(role).catch(() => {});
      }
    }

    if (WELCOME_CHANNEL_ID) {
      const channel = member.guild.channels.cache.get(WELCOME_CHANNEL_ID);
      if (channel && channel.isTextBased()) {
        const embed = new EmbedBuilder()
          .setTitle("Welkom bij HuskyCloud × BotForge")
          .setDescription(
            `Welkom <@${member.id}>! Gebruik \`/ticket\` voor een bot of support, of \`/apply\` om te solliciteren voor het team.`
          )
          .setColor(0x6366f1);

        await channel.send({ embeds: [embed] });
      }
    }
  } catch (err) {
    console.error("Fout bij guildMemberAdd:", err);
  }
});

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "ping") {
        await interaction.reply({
          content: `Pong! Latency: **${Math.round(client.ws.ping)}ms**`,
          ephemeral: true
        });
        return;
      }

      if (interaction.commandName === "ticket" || interaction.commandName === "apply") {
        if (!interaction.guild) {
          await interaction.reply({
            content: "Dit commando werkt alleen in een Discord-server.",
            ephemeral: true
          });
          return;
        }

        const isApply = interaction.commandName === "apply";
        const rol = isApply ? interaction.options.getString("rol") : "Bot / Support";
        const extraInfo = isApply
          ? interaction.options.getString("ervaring") || "Niet opgegeven"
          : interaction.options.getString("onderwerp") || "Geen onderwerp opgegeven";

        const cleanUser =
          interaction.user.username
            .toLowerCase()
            .replace(/[^a-z0-9-]/g, "")
            .slice(0, 14) || "user";

        const overwrites = [
          {
            id: interaction.guild.roles.everyone.id,
            deny: [PermissionFlagsBits.ViewChannel]
          },
          {
            id: interaction.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          },
          {
            id: client.user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ManageChannels
            ]
          }
        ];

        if (STAFF_ROLE_ID) {
          overwrites.push({
            id: STAFF_ROLE_ID,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory
            ]
          });
        }

        const channel = await interaction.guild.channels.create({
          name: `${isApply ? "apply" : "ticket"}-${cleanUser}`,
          type: ChannelType.GuildText,
          permissionOverwrites: overwrites
        });

        const embed = new EmbedBuilder()
          .setTitle(isApply ? `Staff Application — ${rol}` : "Nieuw Ticket")
          .setDescription(
            isApply
              ? `Welkom <@${interaction.user.id}>!\n**Rol:** ${rol}\n**Ervaring / Info:** ${extraInfo}`
              : `Welkom <@${interaction.user.id}>!\n**Onderwerp:** ${extraInfo}\nBeschrijf hier je wensen voor je bot of hosting.`
          )
          .setColor(isApply ? 0x06b6d4 : 0x6366f1);

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("close_ticket_channel")
            .setLabel(isApply ? "Sluit Apply" : "Sluit Ticket")
            .setStyle(ButtonStyle.Danger)
        );

        await channel.send({
          content: `<@${interaction.user.id}>${STAFF_ROLE_ID ? ` <@&${STAFF_ROLE_ID}>` : ""}`,
          embeds: [embed],
          components: [row]
        });

        await notifyPortal({
          source: "discord-bot",
          type: isApply ? "staff_apply" : "ticket",
          discordUserId: interaction.user.id,
          discordUsername: interaction.user.tag,
          role: isApply ? rol : "",
          details: extraInfo,
          channelId: channel.id
        });

        await interaction.reply({
          content: `Je kanaal is aangemaakt: ${channel}`,
          ephemeral: true
        });
      }
    }

    if (interaction.isButton() && interaction.customId === "close_ticket_channel") {
      await interaction.reply({ content: "Dit kanaal wordt over 3 seconden gesloten..." });
      setTimeout(() => {
        interaction.channel.delete().catch(() => {});
      }, 3000);
    }
  } catch (err) {
    console.error("Fout bij interactionCreate:", err);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({
        content: "Er ging iets mis bij het uitvoeren van deze actie.",
        ephemeral: true
      }).catch(() => {});
    }
  }
});

client.login(DISCORD_TOKEN);
