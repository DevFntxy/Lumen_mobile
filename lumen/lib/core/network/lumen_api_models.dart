typedef JsonMap = Map<String, dynamic>;

class ApiAccount {
  const ApiAccount({
    required this.sub,
    this.username,
    this.email,
    this.lastSeen,
  });

  factory ApiAccount.fromJson(JsonMap json) => ApiAccount(
    sub: json['sub'] as String,
    username: json['username'] as String?,
    email: json['email'] as String?,
    lastSeen: json['last_seen'] as String?,
  );

  final String sub;
  final String? username;
  final String? email;
  final String? lastSeen;
}

class ApiItem {
  const ApiItem({
    required this.id,
    required this.name,
    required this.description,
    required this.stackable,
  });

  factory ApiItem.fromJson(JsonMap json) => ApiItem(
    id: json['id'] as String,
    name: json['name'] as String,
    description: json['description'] as String? ?? '',
    stackable: json['stackable'] as bool,
  );

  final String id;
  final String name;
  final String description;
  final bool stackable;
}

class ApiVersion {
  const ApiVersion({required this.apiVersion, required this.minClientVersion});

  factory ApiVersion.fromJson(JsonMap json) => ApiVersion(
    apiVersion: json['api_version'] as String,
    minClientVersion: json['min_client_version'] as String,
  );

  final String apiVersion;
  final String minClientVersion;
}

class SaveSummary {
  const SaveSummary({
    required this.id,
    required this.scene,
    required this.level,
    required this.chapter,
    required this.playtimeSeconds,
    required this.updatedAt,
  });

  factory SaveSummary.fromJson(JsonMap json) => SaveSummary(
    id: json['id'] as int,
    scene: json['scene'] as String,
    level: json['level'] as int,
    chapter: json['chapter'] as String,
    playtimeSeconds: json['playtime_seconds'] as int,
    updatedAt: json['updated_at'] as String,
  );

  final int id;
  final String scene;
  final int level;
  final String chapter;
  final int playtimeSeconds;
  final String updatedAt;
}

class GameSave {
  const GameSave({
    required this.id,
    required this.version,
    required this.updatedAt,
    required this.data,
  });

  factory GameSave.fromJson(JsonMap json) => GameSave(
    id: json['id'] as int,
    version: json['version'] as int,
    updatedAt: json['updated_at'] as String,
    data: GameSaveData.fromJson(Map<String, dynamic>.from(json['data'] as Map)),
  );

  final int id;
  final int version;
  final String updatedAt;
  final GameSaveData data;
}

class GameSaveData {
  const GameSaveData({
    this.schemaVersion = 1,
    required this.scene,
    required this.checkpointId,
    this.level = 1,
    this.exp = 0,
    this.hp = 100,
    required this.chapter,
    this.storyFlags = const {},
    this.unlockedZones = const [],
    this.pickedItems = const [],
    this.minigames = const [],
    this.inventory = const [],
    this.playtimeSeconds = 0,
    this.clientSavedAt,
  });

  factory GameSaveData.fromJson(JsonMap json) => GameSaveData(
    schemaVersion: json['schema_version'] as int? ?? 1,
    scene: json['scene'] as String,
    checkpointId: json['checkpoint_id'] as String,
    level: json['level'] as int? ?? 1,
    exp: json['exp'] as int? ?? 0,
    hp: json['hp'] as int? ?? 100,
    chapter: json['chapter'] as String,
    storyFlags: Map<String, dynamic>.from(
      json['story_flags'] as Map? ?? const {},
    ),
    unlockedZones: List<String>.from(
      json['unlocked_zones'] as List? ?? const [],
    ),
    pickedItems: List<String>.from(json['picked_items'] as List? ?? const []),
    minigames: (json['minigames'] as List? ?? const [])
        .map(
          (item) =>
              MinigameState.fromJson(Map<String, dynamic>.from(item as Map)),
        )
        .toList(),
    inventory: (json['inventory'] as List? ?? const [])
        .map(
          (item) =>
              InventoryEntry.fromJson(Map<String, dynamic>.from(item as Map)),
        )
        .toList(),
    playtimeSeconds: json['playtime_seconds'] as int? ?? 0,
    clientSavedAt: json['client_saved_at'] as String?,
  );

  final int schemaVersion;
  final String scene;
  final String checkpointId;
  final int level;
  final int exp;
  final int hp;
  final String chapter;
  final JsonMap storyFlags;
  final List<String> unlockedZones;
  final List<String> pickedItems;
  final List<MinigameState> minigames;
  final List<InventoryEntry> inventory;
  final int playtimeSeconds;
  final String? clientSavedAt;

  JsonMap toJson() => {
    'schema_version': schemaVersion,
    'scene': scene,
    'checkpoint_id': checkpointId,
    'level': level,
    'exp': exp,
    'hp': hp,
    'chapter': chapter,
    'story_flags': storyFlags,
    'unlocked_zones': unlockedZones,
    'picked_items': pickedItems,
    'minigames': minigames.map((item) => item.toJson()).toList(),
    'inventory': inventory.map((item) => item.toJson()).toList(),
    'playtime_seconds': playtimeSeconds,
    'client_saved_at': clientSavedAt,
  };
}

class MinigameState {
  const MinigameState({required this.id, this.locked = false});

  factory MinigameState.fromJson(JsonMap json) => MinigameState(
    id: json['id'] as String,
    locked: json['locked'] as bool? ?? false,
  );

  final String id;
  final bool locked;

  JsonMap toJson() => {'id': id, 'locked': locked};
}

class InventoryEntry {
  const InventoryEntry({required this.itemId, required this.qty, this.slot});

  factory InventoryEntry.fromJson(JsonMap json) => InventoryEntry(
    itemId: json['item_id'] as String,
    qty: json['qty'] as int,
    slot: json['slot'] as int?,
  );

  final String itemId;
  final int qty;
  final int? slot;

  JsonMap toJson() => {'item_id': itemId, 'qty': qty, 'slot': slot};
}
