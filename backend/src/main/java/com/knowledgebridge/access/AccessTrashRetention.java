package com.knowledgebridge.access;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Permanently deletes people and (empty) groups that have been in Trash longer than the People and access Trash period. */
@Component
public class AccessTrashRetention {
  private static final Logger log = LoggerFactory.getLogger(AccessTrashRetention.class);

  private final AccessAdminService people;
  private final GroupAdminService groups;
  private final AccessTrashSettings settings;

  public AccessTrashRetention(AccessAdminService people, GroupAdminService groups, AccessTrashSettings settings) {
    this.people = people;
    this.groups = groups;
    this.settings = settings;
  }

  @Scheduled(initialDelay = 90_000, fixedDelay = 3_600_000)
  public void purgeExpired() {
    int days = settings.days();
    int deletedPeople = people.purgeExpired(days);
    int deletedGroups = groups.purgeExpired(days);
    if (deletedPeople + deletedGroups > 0) log.info("Purged {} person(s) and {} group(s) from Trash", deletedPeople, deletedGroups);
  }
}
